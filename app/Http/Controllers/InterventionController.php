<?php

namespace App\Http\Controllers;

use App\Models\Assignment;
use App\Models\Building;
use App\Models\Intervention;
use App\Models\Mission;
use App\Models\Document;
use App\Models\Syndic;
use App\Models\Notification;
use App\Models\User;
use App\Services\NotificationService as PushNotificationService;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;
use Carbon\Carbon;

class InterventionController extends Controller
{
    protected $pushNotificationService;
    protected $aiService;

    public function __construct(PushNotificationService $pushNotificationService, \App\Services\AiService $aiService)
    {
        $this->pushNotificationService = $pushNotificationService;
        $this->aiService = $aiService;
    }

    public function store(Request $request)
    {
        $validated = $request->validate([
            'title' => 'required|string',
            'description' => 'required|string',
            'addressFull' => 'required|string',
            'urgency' => 'required|string',
            'role' => 'required|string',
            'syndicId' => 'nullable|string',
            'status' => 'nullable|string',
            'sector' => 'nullable|string',
            'onSiteContactName' => 'required|string',
            'onSiteContactPhone' => 'required|string',
            'onSiteContactEmail' => 'nullable|string',
            ...\App\Support\UploadRules::fileFields(),
        ]);

        // 1. Find or create building
        $building = Building::where('address', $validated['addressFull'])->first();
        if (!$building) {
            $building = Building::create([
                'address' => $validated['addressFull'],
                'syndic_id' => $validated['syndicId'] ?? null,
                'city' => 'Unknown',
            ]);
        }

        $entity = null;
        $user = $request->user();
        // Client users can only send mission requests; staff create interventions directly
        $type = $user->isClient() ? 'mission' : $request->input('type', 'intervention');
        $required = $type === 'mission' ? 'missions.create' : 'interventions.create';
        if (!$user->hasPermission($required)) {
            return response()->json(['success' => false, 'message' => __('You are not allowed to perform this action.')], 403);
        }

        $translations = $this->aiService->translateToFill($validated['title'], $validated['description']);

        if ($type === 'mission') {
            $entity = Mission::create([
                'building_id' => $building->id,
                'syndic_id' => $validated['syndicId'] ?? null,
                'requested_by' => $validated['role'],
                'title' => $validated['title'],
                'description' => $validated['description'],
                'title_en' => $translations['title']['en'] ?? $validated['title'],
                'title_fr' => $translations['title']['fr'] ?? $validated['title'],
                'title_nl' => $translations['title']['nl'] ?? $validated['title'],
                'description_en' => $translations['description']['en'] ?? $validated['description'],
                'description_fr' => $translations['description']['fr'] ?? $validated['description'],
                'description_nl' => $translations['description']['nl'] ?? $validated['description'],
                'urgency' => $validated['urgency'],
                'status' => 'PENDING',
                'category' => $validated['sector'] ?? 'GENERAL',
                'sector' => $validated['sector'] ?? 'GENERAL',
                'on_site_contact_name' => $validated['onSiteContactName'] ?? null,
                'on_site_contact_phone' => $validated['onSiteContactPhone'] ?? null,
                'on_site_contact_email' => $validated['onSiteContactEmail'] ?? null,
            ]);

            // Notify Admins about new Mission (push to phone + in-app)
            $this->pushNotificationService->notifyNewMission($entity);
        } else {
            $entity = Intervention::create([
                'building_id' => $building->id,
                'syndic_id' => $validated['syndicId'] ?? null,
                'pro_id' => $request->pro_id ?? null,
                'title' => $validated['title'],
                'description' => $validated['description'],
                'title_en' => $translations['title']['en'] ?? $validated['title'],
                'title_fr' => $translations['title']['fr'] ?? $validated['title'],
                'title_nl' => $translations['title']['nl'] ?? $validated['title'],
                'description_en' => $translations['description']['en'] ?? $validated['description'],
                'description_fr' => $translations['description']['fr'] ?? $validated['description'],
                'description_nl' => $translations['description']['nl'] ?? $validated['description'],
                'urgency' => $validated['urgency'],
                'status' => (($validated['status'] ?? null) === 'COMPLETED' && !$user->hasPermission('interventions.reopen'))
                    ? 'PENDING'
                    : ($validated['status'] ?? 'PENDING'),
                'category' => $validated['sector'] ?? 'GENERAL',
                'sector' => $validated['sector'] ?? 'GENERAL',
                'on_site_contact_name' => $validated['onSiteContactName'] ?? null,
                'on_site_contact_phone' => $validated['onSiteContactPhone'] ?? null,
                'on_site_contact_email' => $validated['onSiteContactEmail'] ?? null,
            ]);

            if ($entity->pro_id) {
                Assignment::record($entity->id, null, (int) $entity->pro_id, $user->id);
                $this->notifyAssignedUser(User::find($entity->pro_id), $entity);
            }
        }

        // 2. Handle file uploads
        if ($request->hasFile('files')) {
            foreach ($request->file('files') as $file) {
                $path = $file->store('documents', 'public');
                $entity->documents()->create([
                    'file_path' => $path,
                    'file_name' => $file->getClientOriginalName(),
                    'file_type' => $file->getClientMimeType(),
                ]);
            }
        }

        if ($request->hasFile('photos')) {
            foreach ($request->file('photos') as $file) {
                $path = $file->store('photos', 'public');
                $entity->documents()->create([
                    'file_path' => $path,
                    'file_name' => $file->getClientOriginalName(),
                    'file_type' => $file->getClientMimeType(),
                ]);
            }
        }

        return response()->json([
            'message' => __('Request created successfully'),
            'data' => $entity->load('documents'),
            'type' => $type
        ], 201);
    }


    public function getBuildings()
    {
        return response()->json(Building::all());
    }

    public function getSyndics()
    {
        return response()->json(Syndic::all());
    }

    /**
     * Field workers (the PROFESSIONAL / TECHNICIAN role used by the mobile app)
     * only get the work that is assigned to them. Dispatchers and admins still
     * see everything so they can assign and manage the whole team.
     */
    private function isFieldWorker(?User $user): bool
    {
        return $user !== null
            && !$user->isClient()
            && in_array(strtoupper((string) $user->role), ['PROFESSIONAL', 'TECHNICIAN'], true);
    }

    /** Restrict a mission query to the missions assigned to this field worker. */
    private function onlyAssignedMissions($query, User $user)
    {
        return $query->where('assigned_user_id', $user->id);
    }

    /** Restrict an intervention query to the interventions assigned to this field worker. */
    private function onlyAssignedInterventions($query, User $user)
    {
        return $query->where(function ($q) use ($user) {
            $q->where('pro_id', $user->id)
              ->orWhereHas('assignments', function ($assignmentQuery) use ($user) {
                  $assignmentQuery->where('user_id', $user->id)
                                  ->whereNull('unassigned_at');
              });
        });
    }

    /** Whether this intervention is currently assigned to the given field worker. */
    private function interventionBelongsTo(Intervention $intervention, User $user): bool
    {
        if ((int) $intervention->pro_id === (int) $user->id) {
            return true;
        }

        if ($intervention->assignments()->where('user_id', $user->id)->whereNull('unassigned_at')->exists()) {
            return true;
        }

        // fallback: the mission this intervention was made from is assigned to the user
        $missionId = $intervention->assignments()->whereNotNull('mission_id')->value('mission_id');

        return $missionId !== null && Mission::where('id', $missionId)->where('assigned_user_id', $user->id)->exists();
    }

    /** Runs a side effect (notification, history, e-mail) whose failure must never undo or fail a save that already happened. */
    private function bestEffort(callable $step, string $what, array &$warnings = []): void
    {
        try {
            $step();
        } catch (\Throwable $e) {
            \Illuminate\Support\Facades\Log::warning("Intervention update: {$what} failed: " . $e->getMessage());
            $warnings[] = $what;
        }
    }

    /**
     * The uploads of a technician's phone are checked one by one and a file that does not pass is left out
     * (and reported in `warnings`) instead of failing the whole save. Admins keep the strict validation.
     *
     * @return array{0: array<int, \Illuminate\Http\UploadedFile>, 1: array<int, \Illuminate\Http\UploadedFile>, 2: array<int, string>}
     */
    private function acceptableUploads(Request $request): array
    {
        $rules = \App\Support\UploadRules::fileFields();
        $photos = [];
        $files = [];
        $skipped = [];

        foreach (['photos' => 'photos.*', 'files' => 'files.*'] as $field => $ruleKey) {
            foreach ((array) $request->file($field) as $file) {
                if (!$file instanceof \Illuminate\Http\UploadedFile) {
                    continue;
                }
                $valid = !$file->getError()
                    && \Illuminate\Support\Facades\Validator::make([$field => $file], [$field => str_replace('|', '|', $rules[$ruleKey])])->passes();
                if ($valid) {
                    $field === 'photos' ? $photos[] = $file : $files[] = $file;
                } else {
                    $skipped[] = (string) $file->getClientOriginalName();
                }
            }
        }

        return [$photos, $files, $skipped];
    }

    public function getMissions()
    {
        $user = auth('sanctum')->user();

        $query = Mission::with(['documents', 'email', 'building', 'syndic', 'updates', 'assignedUser:id,name,email,role,phone'])
            // Missions without any address stay visible, at the end of the list
            ->orderByRaw("CASE WHEN building_id IS NULL AND (extracted_address IS NULL OR TRIM(extracted_address) = '') THEN 1 ELSE 0 END")
            ->latest();

        if ($user && $user->isClient()) {
            $query->where(function ($q) use ($user) {
                $q->where('syndic_id', $user->id)
                  ->orWhere('on_site_contact_email', $user->email)
                  ->orWhereHas('email', function ($emailQuery) use ($user) {
                      $emailQuery->where('from_address', $user->email);
                  });
            });
        } elseif ($this->isFieldWorker($user)) {
            $this->onlyAssignedMissions($query, $user);
        }

        return response()->json($query->get());
    }

    public function getMissionById($id)
    {
        $user = auth('sanctum')->user();
        $query = Mission::with(['documents', 'email', 'building', 'updates', 'assignedUser:id,name,email,role,phone']);
        
        if ($user && $user->isClient()) {
            $query->where(function ($q) use ($user) {
                $q->where('syndic_id', $user->id)
                  ->orWhere('on_site_contact_email', $user->email)
                  ->orWhereHas('email', function ($emailQuery) use ($user) {
                      $emailQuery->where('from_address', $user->email);
                  });
            });
        } elseif ($this->isFieldWorker($user)) {
            $this->onlyAssignedMissions($query, $user);
        }
        
        $mission = $query->findOrFail($id);
        return response()->json($mission);
    }

    public function getInterventions()
    {
        $user = auth('sanctum')->user();
        
        $query = Intervention::with(['documents', 'building', 'professional', 'syndic', 'submitter:id,name', 'approver:id,name']);

        if ($user && $user->isClient()) {
            $query->where(function ($q) use ($user) {
                $q->where('syndic_id', $user->id)
                  ->orWhere('on_site_contact_email', $user->email);
            });
        } elseif ($this->isFieldWorker($user)) {
            $this->onlyAssignedInterventions($query, $user);
        }

        return response()->json($query->get());
    }

    public function getInterventionById($id)
    {
        $user = auth('sanctum')->user();
        $query = Intervention::with(['documents', 'building', 'professional', 'syndic', 'submitter:id,name', 'approver:id,name']);

        if ($user && $user->isClient()) {
            $query->where(function ($q) use ($user) {
                $q->where('syndic_id', $user->id)
                  ->orWhere('on_site_contact_email', $user->email);
            });
        } elseif ($this->isFieldWorker($user)) {
            $this->onlyAssignedInterventions($query, $user);
        }

        $intervention = $query->findOrFail($id);
        return response()->json($intervention);
    }

    public function approveMission(Request $request, $id)
    {
        $request->validate([
            'assigned_user_id' => ['nullable', \Illuminate\Validation\Rule::in(User::staff()->pluck('id')->all())],
        ]);

        try {
            return \Illuminate\Support\Facades\DB::transaction(function () use ($request, $id) {
                $mission = Mission::with('documents')->findOrFail($id);

                $buildingId = $mission->building_id;

                // 1. If no building assigned, try to find one from extracted_address
                if (!$buildingId && $mission->extracted_address) {
                    $raw = $mission->extracted_address;
                    $normalizedRaw = strtolower(preg_replace('/[^a-z0-9\s]/i', '', $raw));
                    
                    // Try normalized match against existing buildings
                    $buildings = Building::all();
                    foreach ($buildings as $b) {
                        $normalizedExisting = strtolower(preg_replace('/[^a-z0-9\s]/i', '', $b->address));
                        if ($normalizedExisting === $normalizedRaw || str_contains($normalizedExisting, $normalizedRaw) || str_contains($normalizedRaw, $normalizedExisting)) {
                            $buildingId = $b->id;
                            break;
                        }
                    }

                    // If still no building found, create a new one
                    if (!$buildingId) {
                        $building = Building::create([
                            'address' => $raw,
                            'city' => 'Unknown',
                            'syndic_id' => $mission->syndic_id,
                            'admin_note' => 'Automatically created during mission approval.',
                        ]);
                        $buildingId = $building->id;
                    }
                    
                    $mission->update(['building_id' => $buildingId]);
                }

                // 2. Validate we have a building now
                if (!$buildingId) {
                    return response()->json([
                        'message' => __('This mission is missing an address. Please assign a building to it before approving.')
                    ], 422);
                }

                $assignedUserId = $request->assigned_user_id ? (int) $request->assigned_user_id : null;

                $mission->update(['status' => 'APPROVED', 'assigned_user_id' => $assignedUserId]);

                // 3. Create an Intervention based on the mission
                $intervention = Intervention::create([
                    'building_id' => $buildingId,
                    'syndic_id' => $mission->syndic_id,
                    'pro_id' => $assignedUserId,
                    'title' => $mission->title ?? 'Approved Mission',
                    'title_en' => $mission->title_en,
                    'title_fr' => $mission->title_fr,
                    'title_nl' => $mission->title_nl,
                    'description' => $mission->description ?? 'No description provided.',
                    'description_en' => $mission->description_en,
                    'description_fr' => $mission->description_fr,
                    'description_nl' => $mission->description_nl,
                    'category' => $mission->category ?? 'GENERAL',
                    'sector' => $mission->sector ?? 'GENERAL',
                    'urgency' => $mission->urgency ?? 'MEDIUM',
                    'status' => 'PENDING',
                    'scheduled_date' => ($request->scheduled_date && $request->scheduled_date !== 'null') ? Carbon::parse($request->scheduled_date) : null,
                    'on_site_contact_name' => $mission->on_site_contact_name,
                    'on_site_contact_phone' => $mission->on_site_contact_phone,
                    'on_site_contact_email' => $mission->on_site_contact_email,
                    'extracted_syndic_name' => $mission->extracted_syndic_name,
                    // the customer's job reference, shown in the title of the report ("Report Vanakel Group AO-3008")
                    'reference' => \App\Support\MissionReference::clean($mission->reference) ?? $mission->reference,
                ]);

                // 4. Copy documents from mission to intervention
                foreach ($mission->documents as $doc) {
                    $intervention->documents()->create([
                        'file_path' => $doc->file_path,
                        'file_name' => $doc->file_name,
                        'file_type' => $doc->file_type,
                    ]);
                }

                // 5. Link the mission to the chosen user and keep a history of who worked on it
                if ($assignedUserId) {
                    Assignment::record($intervention->id, $mission->id, $assignedUserId, $request->user()?->id);
                    $this->notifyAssignedUser(User::find($assignedUserId), $intervention);
                }

                // 6. Notify Syndic about Approval
                if ($mission->syndic_id) {
                    // Only notify the syndic of this mission (no fallback: it would notify a random syndic)
                    $syndic = User::where('id', $mission->syndic_id)->where('role', 'SYNDIC')->first();
                    
                    if ($syndic) {
                        $this->pushNotificationService->notifyUser(
                            $syndic,
                            'mission_approved',
                            fn (string $locale) => ['title' => \App\Support\MessageText::field($mission, 'title', $locale)],
                            ['type' => 'intervention', 'intervention_id' => $intervention->id],
                            'intervention'
                        );
                    }
                }

                return response()->json([
                    'message' => __('Mission approved successfully'),
                    'mission' => $mission,
                    'intervention' => $intervention->load('documents')
                ]);
            });
        } catch (\Exception $e) {
            return response()->json([
                'message' => __('Failed to approve mission: :error', ['error' => $e->getMessage()])
            ], 500);
        }
    }

    public function rejectMission($id)
    {
        $mission = Mission::findOrFail($id);
        $mission->update(['status' => 'REJECTED']);

        // Notify Syndic about Rejection
        if ($mission->syndic_id) {
            $syndic = User::where('id', $mission->syndic_id)->where('role', 'SYNDIC')->first();
            if ($syndic) {
                $this->pushNotificationService->notifyUser(
                    $syndic,
                    'mission_rejected',
                    fn (string $locale) => ['title' => \App\Support\MessageText::field($mission, 'title', $locale)],
                    ['type' => 'mission', 'mission_id' => $mission->id],
                    'mission'
                );
            }
        }

        return response()->json([
            'message' => __('Mission rejected successfully'),
            'mission' => $mission
        ]);
    }

    /**
     * Delete a mission (requires missions.delete). It is a soft delete: the mission is only hidden
     * (deleted_at), with its files, updates and history, so it can be restored. Interventions made
     * from it are untouched.
     */
    public function destroyMission($id)
    {
        Mission::findOrFail($id)->delete();

        return response()->json(['success' => true, 'message' => __('Mission deleted.')]);
    }

    public function updateMission(Request $request, $id)
    {
        $mission = Mission::findOrFail($id);
        
        $validated = $request->validate([
            'title' => 'sometimes|nullable|string',
            'description' => 'sometimes|nullable|string',
            'sector' => 'sometimes|string',
            'urgency' => 'sometimes|string',
            'buildingId' => 'sometimes|nullable|string',
            'addressFull' => 'sometimes|nullable|string|max:255',
            'syndicId' => 'sometimes|nullable|string',
            'onSiteContactName' => 'sometimes|nullable|string',
            'onSiteContactPhone' => 'sometimes|nullable|string',
            'onSiteContactEmail' => 'sometimes|nullable|string',
            ...\App\Support\UploadRules::fileFields(),
        ]);
        // files are saved below, they are not columns of the missions table
        $validated = array_diff_key($validated, array_flip(['files', 'photos']));

        if (array_key_exists('sector', $validated)) {
            $validated['category'] = $validated['sector'];
        }

        if (array_key_exists('onSiteContactName', $validated)) {
            $validated['on_site_contact_name'] = $validated['onSiteContactName'];
            unset($validated['onSiteContactName']);
        }
        if (array_key_exists('onSiteContactPhone', $validated)) {
            $validated['on_site_contact_phone'] = $validated['onSiteContactPhone'];
            unset($validated['onSiteContactPhone']);
        }
        if (array_key_exists('onSiteContactEmail', $validated)) {
            $validated['on_site_contact_email'] = $validated['onSiteContactEmail'];
            unset($validated['onSiteContactEmail']);
        }

        // A mission from an email may have no text yet: an empty field keeps what is there
        foreach (['title', 'description'] as $field) {
            if (array_key_exists($field, $validated) && blank($validated[$field])) {
                unset($validated[$field]);
            }
        }

        if (array_key_exists('buildingId', $validated)) {
            // "null" / unknown ids (an unset value sent as text) simply mean: no building
            $validated['building_id'] = Building::whereKey(ctype_digit((string) $validated['buildingId']) ? $validated['buildingId'] : 0)->value('id');
            unset($validated['buildingId']);
        }

        if (array_key_exists('syndicId', $validated)) {
            $validated['syndic_id'] = $validated['syndicId'];
            unset($validated['syndicId']);
        }

        // The mobile app edits the address as text: link the mission to that building
        $typedAddress = trim((string) ($validated['addressFull'] ?? ''));
        unset($validated['addressFull']);
        if ($typedAddress !== '' && empty($validated['building_id'])) {
            $normalize = fn (?string $address) => strtolower(preg_replace('/[^a-z0-9]/i', '', (string) $address));
            $current = $mission->building?->address ?? $mission->extracted_address;

            if ($normalize($typedAddress) !== $normalize($current)) {
                // Exact match only: "Rue Haute 1" must never land on "Rue Haute 12"
                $building = Building::all()->first(fn ($b) => $normalize($b->address) === $normalize($typedAddress))
                    ?? Building::create([
                        'address' => $typedAddress,
                        'city' => 'Unknown',
                        'syndic_id' => $validated['syndic_id'] ?? $mission->syndic_id,
                        'admin_note' => 'Automatically created during mission update.',
                    ]);
                $validated['building_id'] = $building->id;
                $validated['extracted_address'] = null;
            }
        }

        // The form shows the text in the user's language. Sent back unchanged, it must not
        // replace the original text or trigger a new translation of every language.
        $unchanged = fn (string $field) => !array_key_exists($field, $validated) || in_array(
            $validated[$field],
            [$mission->$field, $mission->{"{$field}_en"}, $mission->{"{$field}_fr"}, $mission->{"{$field}_nl"}],
            true
        );
        if ($unchanged('title') && $unchanged('description')) {
            unset($validated['title'], $validated['description']);
        }

        // Re-translate if title or description changed
        if (array_key_exists('title', $validated) || array_key_exists('description', $validated)) {
            $newTitle = $validated['title'] ?? $mission->title;
            $newDesc = $validated['description'] ?? $mission->description;
            $translations = $this->aiService->translateToFill($newTitle, $newDesc);
            
            $validated['title_en'] = $translations['title']['en'] ?? $newTitle;
            $validated['title_fr'] = $translations['title']['fr'] ?? $newTitle;
            $validated['title_nl'] = $translations['title']['nl'] ?? $newTitle;
            $validated['description_en'] = $translations['description']['en'] ?? $newDesc;
            $validated['description_fr'] = $translations['description']['fr'] ?? $newDesc;
            $validated['description_nl'] = $translations['description']['nl'] ?? $newDesc;
        }

        $mission->update($validated);
        
        // Handle additional file uploads if any
        if ($request->hasFile('files')) {
            foreach ($request->file('files') as $file) {
                $path = $file->store('documents', 'public');
                $mission->documents()->create([
                    'file_path' => $path,
                    'file_name' => $file->getClientOriginalName(),
                    'file_type' => $file->getClientMimeType(),
                ]);
            }
        }

        if ($request->hasFile('photos')) {
            foreach ($request->file('photos') as $file) {
                $path = $file->store('photos', 'public');
                $mission->documents()->create([
                    'file_path' => $path,
                    'file_name' => $file->getClientOriginalName(),
                    'file_type' => $file->getClientMimeType(),
                ]);
            }
        }

        return response()->json([
            'message' => __('Mission updated successfully'),
            'mission' => $mission->fresh()->load(['documents', 'building', 'syndic'])
        ]);
    }

    public function updateIntervention(Request $request, $id)
    {
        $intervention = Intervention::findOrFail($id);

        // A field worker can only update work that is assigned to them.
        if ($this->isFieldWorker($request->user()) && !$this->interventionBelongsTo($intervention, $request->user())) {
            return response()->json([
                'success' => false,
                'message' => __('This intervention is not assigned to you.'),
            ], 403);
        }
        
        $actingUser = $request->user();
        $lenientFiles = $this->isFieldWorker($actingUser); // a technician's phone must not lose a save over one bad file

        // A retry of a save that already went through (the answer was lost on the way): answer "done" again
        $submissionKey = $request->filled('submission_id') ? 'intervention-submission:' . $id . ':' . substr((string) $request->input('submission_id'), 0, 100) : null;
        if ($submissionKey && \Illuminate\Support\Facades\Cache::has($submissionKey)) {
            return response()->json([
                'message' => __('Intervention updated successfully'),
                'intervention' => $intervention->fresh()->load(['documents', 'building', 'professional', 'syndic', 'submitter:id,name', 'approver:id,name']),
                'report' => null,
                'submitted' => true,
                'duplicate' => true,
            ]);
        }

        $validated = $request->validate([
            'submission_id' => 'sometimes|nullable|string|max:100',
            'status' => 'sometimes|string',
            'pro_id' => 'sometimes|nullable',
            'scheduled_date' => 'sometimes|date',
            'admin_feedback' => 'sometimes|nullable|string',
            'on_site_contact_name' => 'sometimes|nullable|string',
            'on_site_contact_phone' => 'sometimes|nullable|string',
            'on_site_contact_email' => 'sometimes|nullable|string',
            'delay_reason' => 'sometimes|nullable|string',
            'delay_details' => 'sometimes|nullable|string',
            'delayed_reschedule_date' => 'sometimes|nullable|date',
            'completed_at' => 'sometimes|nullable|date',
            'syndic_id' => 'sometimes|nullable|string',
            'reference' => 'sometimes|nullable|string|max:100',
            ...($lenientFiles ? [] : \App\Support\UploadRules::fileFields()),
        ]);

        $oldStatus = $intervention->status;
        $oldProId = $intervention->pro_id;
        $isReviewer = (bool) $actingUser?->hasPermission('interventions.reopen');

        // "Send to Admin": the technician hands the work over for review. Only Completed or Delayed
        // can be sent, and a delay needs its reason. (Checked first: nothing is changed if it fails.)
        $submitting = $request->input('save_mode') === 'SUBMIT';
        if ($submitting) {
            $target = strtoupper((string) ($validated['status'] ?? $oldStatus));
            if (!in_array($target, ['COMPLETED', 'DELAYED', Intervention::PENDING_VALIDATION], true)) {
                return response()->json(['success' => false, 'message' => __('Choose Completed or Delayed before sending to the admin.')], 422);
            }
            if ($target === 'DELAYED' && trim((string) ($validated['delay_reason'] ?? $intervention->delay_reason)) === '') {
                return response()->json(['success' => false, 'message' => __('Select the reason for the delay before sending to the admin.')], 422);
            }
        }

        // Finished work of a technician is never "done" straight away: it waits for an admin to validate it
        // (Pending Validation, in the admin's review queue). Only the admin's approval makes it Completed.
        if (!$isReviewer && $this->isFieldWorker($actingUser)
            && in_array(strtoupper((string) ($validated['status'] ?? '')), ['COMPLETED', Intervention::PENDING_VALIDATION], true)) {
            $validated['status'] = Intervention::PENDING_VALIDATION;
            $submitting = true;
        }

        // Status can be changed by admins / super admins, and by the field worker the
        // intervention is assigned to (checked above). Everyone else is refused.
        $actor = $request->user();
        $isFieldWorker = $this->isFieldWorker($actor);
        if (isset($validated['status']) && $validated['status'] !== $oldStatus) {
            $isAdminOrSuperAdmin = $actor && ($actor->isSuperAdmin() || strtoupper((string) $actor->role) === 'ADMIN');
            if (!$isAdminOrSuperAdmin && !$isFieldWorker) {
                return response()->json([
                    'success' => false,
                    'message' => __('You are not allowed to update this intervention status.'),
                ], 403);
            }
        }

        // A field worker updates the job, not who it is assigned to / for / when (nor the customer's reference)
        if ($isFieldWorker) {
            unset($validated['pro_id'], $validated['syndic_id'], $validated['scheduled_date'], $validated['reference']);
        }

        // A completed mission is locked: only roles with interventions.reopen (admin) may change it
        if ($oldStatus === 'COMPLETED' && !$request->user()->hasPermission('interventions.reopen')) {
            return response()->json([
                'success' => false,
                'message' => __('This mission is completed. Only an admin can change it.'),
            ], 403);
        }

        // Work sent in for validation is the admin's to check: the technician cannot change it meanwhile
        if ($oldStatus === Intervention::PENDING_VALIDATION && !$isReviewer) {
            return response()->json([
                'success' => false,
                'message' => __('This work is waiting for the admin\'s validation. Only an admin can change it.'),
            ], 403);
        }

        if (array_key_exists('reference', $validated)) {
            $validated['reference'] = trim((string) $validated['reference']) ?: null;
        }

        if (($validated['status'] ?? null) === 'COMPLETED' && $oldStatus !== 'COMPLETED'
            && !$isFieldWorker && !$request->user()->hasPermission('interventions.reopen')) {
            return response()->json([
                'success' => false,
                'message' => __('Only an admin can mark a mission as completed.'),
            ], 403);
        }

        if (array_key_exists('syndic_id', $validated) && ($validated['syndic_id'] === 'null' || $validated['syndic_id'] === '')) {
            $validated['syndic_id'] = null;
        }

        if (array_key_exists('pro_id', $validated) && ($validated['pro_id'] === 'null' || $validated['pro_id'] === '')) {
            $validated['pro_id'] = null;
        }

        $updateData = array_diff_key($validated, array_flip(['files', 'photos', 'submission_id']));
        
        // Parse date fields if they exist as ISO strings
        foreach (['scheduled_date', 'completed_at', 'delayed_reschedule_date'] as $field) {
            if (isset($updateData[$field]) && !empty($updateData[$field])) {
                try {
                    $updateData[$field] = Carbon::parse($updateData[$field])->toDateTimeString();
                } catch (\Exception $e) {
                    // Fallback to original if parse fails
                }
            }
        }

        // The closing date follows the status, whichever app saved it (the phone does not send one)
        if (isset($updateData['status']) && $updateData['status'] !== $oldStatus) {
            if ($updateData['status'] === 'COMPLETED') {
                // approved work was finished when the technician sent it in
                $finishedAt = $oldStatus === Intervention::PENDING_VALIDATION && $intervention->submitted_at ? $intervention->submitted_at->toDateTimeString() : now()->toDateTimeString();
                $updateData['completed_at'] = !empty($updateData['completed_at']) ? $updateData['completed_at'] : $finishedAt;
            } elseif ($oldStatus === 'COMPLETED' || $updateData['status'] === Intervention::PENDING_VALIDATION) {
                $updateData['completed_at'] = null; // not done until an admin approves it
            }
        }

        $intervention->update($updateData);

        // An admin who moves work from "Pending Validation" to "Completed" with a normal save (the website) approves it
        $approvedNow = $isReviewer && $oldStatus === Intervention::PENDING_VALIDATION && $intervention->status === 'COMPLETED';
        $technicianId = $intervention->submitted_by;

        // The hand-over to the admin is the most important part: it is recorded right after the status, before anything
        // that could fail (files, notifications).
        if ($submitting) {
            $intervention->update(['submitted_at' => now(), 'submitted_by' => $actor?->id]);
        } elseif ($intervention->submitted_at && $isReviewer
            && ($request->has('save_mode') || array_key_exists('status', $validated))
            && $intervention->status !== Intervention::PENDING_VALIDATION) {
            // reviewed: approved, sent back to the technician, or marked delayed (an admin's edit during the review keeps it waiting)
            $intervention->update(['submitted_at' => null, 'submitted_by' => null]);
        }
        if ($approvedNow) {
            $intervention->update(['approved_at' => now(), 'approved_by' => $actor?->id]);
        }

        // From here the save has happened: remember this submission, so a retry of it (the answer was lost) is answered
        // "done" instead of being refused by the completed-lock.
        if ($submissionKey) {
            \Illuminate\Support\Facades\Cache::put($submissionKey, true, now()->addDay());
        }

        // Everything below is best effort: it is logged when it fails, but the save has happened and is reported as done.
        $warnings = [];

        // Notify Syndic about Status Update (work waiting for validation is not news for the syndic yet: they hear
        // about it once the admin approved it)
        if (isset($updateData['status']) && $updateData['status'] !== $oldStatus && $updateData['status'] !== Intervention::PENDING_VALIDATION) {
            $this->bestEffort(fn () => $this->notifySyndicOfStatus($intervention, $updateData['status']), 'syndic notification', $warnings);
        }

        // Record the assignment history and notify the newly assigned user
        if (array_key_exists('pro_id', $updateData) && $updateData['pro_id'] != $oldProId) {
            $this->bestEffort(function () use ($intervention, $updateData) {
                $missionId = Assignment::where('intervention_id', $intervention->id)->whereNotNull('mission_id')->value('mission_id');
                Assignment::record($intervention->id, $missionId, $updateData['pro_id'] ? (int) $updateData['pro_id'] : null, auth('sanctum')->id());

                // the mission follows the new assignee, so the previous one loses access to it
                if ($missionId) {
                    Mission::where('id', $missionId)->update(['assigned_user_id' => $updateData['pro_id'] ? (int) $updateData['pro_id'] : null]);
                }

                if ($updateData['pro_id']) {
                    $this->notifyAssignedUser(User::find($updateData['pro_id']), $intervention);
                }
            }, 'assignment history', $warnings);
        }

        // Uploads (with their captions) and caption edits of photos already there
        $this->storeUploads($request, $intervention, $lenientFiles, $warnings);
        $this->bestEffort(fn () => $this->applyDocumentCaptions($request, $intervention), 'photo captions', $warnings);

        if ($submitting) {
            $this->bestEffort(fn () => $this->notifyReviewers($intervention->fresh(), $actor), 'notification to the admins', $warnings);
        }
        if ($approvedNow) {
            $this->bestEffort(fn () => $this->notifyTechnicianOfApproval($intervention, $technicianId, $actor), 'notification to the technician', $warnings);
        }

        // "Save & send e-mail": the report goes out right after the save (the phone only sends
        // save_mode=EMAIL; the website calls send-report itself). A mail problem never undoes the save:
        // the answer says who received the report and who did not.
        $report = null;
        if ($request->input('save_mode') === 'EMAIL') {
            $report = app(\App\Services\InterventionReportService::class)
                ->send($intervention->fresh()->load(['building.syndic', 'syndic', 'professional', 'documents']));
        }

        return response()->json([
            'message' => __('Intervention updated successfully'),
            'intervention' => $intervention->fresh()->load(['documents', 'building', 'professional', 'syndic', 'submitter:id,name', 'approver:id,name']),
            'report' => $report,
            'submitted' => $submitting,
            'warnings' => $warnings,
        ]);
    }

    /**
     * The admin approves the technician's work: it becomes Completed ("Done"). The admin may correct the report in
     * the same request (technical observations, the customer's reference, the on-site contact, photo captions, extra
     * photos / files). The app then builds the final PDF and lets the admin save or e-mail it.
     *
     * A repeat of an approval whose answer was lost is answered "done" again.
     */
    public function approveIntervention(Request $request, $id)
    {
        $intervention = Intervention::findOrFail($id);
        $actor = $request->user();

        if ($intervention->status === 'COMPLETED' && $intervention->approved_at) {
            return response()->json([
                'message' => __('Intervention approved.'),
                'intervention' => $this->withDetails($intervention),
                'already_approved' => true,
                'warnings' => [],
            ]);
        }
        if ($intervention->status !== Intervention::PENDING_VALIDATION) {
            return response()->json(['success' => false, 'message' => __('Only work waiting for validation can be approved.')], 422);
        }

        $validated = $request->validate([
            'admin_feedback' => 'sometimes|nullable|string',
            'reference' => 'sometimes|nullable|string|max:100',
            'on_site_contact_name' => 'sometimes|nullable|string',
            'on_site_contact_phone' => 'sometimes|nullable|string',
            'on_site_contact_email' => 'sometimes|nullable|string',
            ...\App\Support\UploadRules::fileFields(),
        ]);
        $edits = array_diff_key($validated, array_flip(['files', 'photos']));
        if (array_key_exists('reference', $edits)) {
            $edits['reference'] = trim((string) $edits['reference']) ?: null;
        }

        $technicianId = $intervention->submitted_by;
        $intervention->update($edits + [
            'status' => 'COMPLETED',
            'completed_at' => $intervention->submitted_at ?? now(), // when the technician finished the work
            'approved_at' => now(),
            'approved_by' => $actor?->id,
            'submitted_at' => null,
            'submitted_by' => null,
        ]);

        // the approval is saved: what follows never undoes it
        $warnings = [];
        $this->storeUploads($request, $intervention, false, $warnings);
        $this->bestEffort(fn () => $this->applyDocumentCaptions($request, $intervention), 'photo captions', $warnings);
        $this->bestEffort(fn () => $this->notifyTechnicianOfApproval($intervention, $technicianId, $actor), 'notification to the technician', $warnings);
        $this->bestEffort(fn () => $this->notifySyndicOfStatus($intervention, 'COMPLETED'), 'syndic notification', $warnings);

        return response()->json([
            'message' => __('Intervention approved.'),
            'intervention' => $this->withDetails($intervention),
            'already_approved' => false,
            'warnings' => $warnings,
        ]);
    }

    private function withDetails(Intervention $intervention): Intervention
    {
        return $intervention->fresh()->load(['documents', 'building', 'professional', 'syndic', 'submitter:id,name', 'approver:id,name']);
    }

    /**
     * Stores the uploaded photos and files. A photo's caption comes in photo_captions[<file name>] (by name, so a file
     * left out on the way never shifts the captions of the others). With [$lenient] (a technician's phone) a bad
     * file is skipped and reported; each file is stored on its own so one failure does not lose the others.
     */
    private function storeUploads(Request $request, Intervention $intervention, bool $lenient, array &$warnings): void
    {
        $photoFiles = $request->file('photos') ?? [];
        $documentFiles = $request->file('files') ?? [];
        $skippedFiles = [];
        if ($lenient) {
            [$photoFiles, $documentFiles, $skippedFiles] = $this->acceptableUploads($request);
        }
        $captions = $request->input('photo_captions');
        $captions = is_array($captions) ? $captions : [];

        foreach ([['photos', (array) $photoFiles], ['documents', (array) $documentFiles]] as [$folder, $uploads]) {
            foreach ($uploads as $file) {
                $this->bestEffort(function () use ($intervention, $file, $folder, $captions) {
                    $path = $file->store($folder, 'public');
                    $intervention->documents()->create([
                        'file_path' => $path,
                        'file_name' => $file->getClientOriginalName(),
                        'file_type' => $file->getClientMimeType(),
                        'caption' => $folder === 'photos' ? $this->cleanCaption($captions[$file->getClientOriginalName()] ?? null) : null,
                    ]);
                }, 'file ' . $file->getClientOriginalName(), $warnings);
            }
        }
        foreach ($skippedFiles as $name) {
            $warnings[] = 'file ' . $name;
        }
    }

    /** document_captions[<document id>] = text: the caption under that photo in the report (empty removes it). */
    private function applyDocumentCaptions(Request $request, Intervention $intervention): void
    {
        $captions = $request->input('document_captions');
        if (!is_array($captions)) {
            return;
        }
        foreach ($captions as $documentId => $caption) {
            if (!ctype_digit((string) $documentId)) {
                continue;
            }
            // only this intervention's own documents
            $intervention->documents()->whereKey((int) $documentId)->update(['caption' => $this->cleanCaption($caption)]);
        }
    }

    private function cleanCaption($value): ?string
    {
        if (!is_scalar($value)) {
            return null;
        }
        $value = trim(mb_substr(preg_replace('/\s+/u', ' ', (string) $value), 0, 500));

        return $value === '' ? null : $value;
    }

    private function notifySyndicOfStatus(Intervention $intervention, string $status): void
    {
        $syndic = $intervention->syndic_id ? User::find($intervention->syndic_id) : null;
        if (!$syndic) {
            return;
        }
        $this->pushNotificationService->notifyUser(
            $syndic,
            'intervention_update',
            fn (string $locale) => [
                'title' => \App\Support\MessageText::field($intervention, 'title', $locale),
                'status' => \App\Support\MessageText::word('status', $status, $locale),
            ],
            ['type' => 'intervention', 'intervention_id' => $intervention->id],
            'intervention'
        );
    }

    /** Tells the technician who sent the work in that the admin approved it. */
    private function notifyTechnicianOfApproval(Intervention $intervention, $technicianId, ?User $admin): void
    {
        $technician = $technicianId ? User::find($technicianId) : null;
        if (!$technician || ($admin && (int) $technician->id === (int) $admin->id)) {
            return;
        }
        $this->pushNotificationService->notifyUser(
            $technician,
            'intervention_approved',
            fn (string $locale) => ['title' => \App\Support\MessageText::field($intervention, 'title', $locale)],
            ['type' => 'intervention', 'intervention_id' => $intervention->id],
            'intervention'
        );
    }

    /** Tells the admins (everyone who may reopen / review interventions) that a technician sent work for review. */
    protected function notifyReviewers(Intervention $intervention, ?User $technician): void
    {
        foreach (User::withPermission('interventions.reopen')->staff()->get() as $reviewer) {
            if ($technician && $reviewer->id === $technician->id) {
                continue;
            }
            $this->pushNotificationService->notifyUser(
                $reviewer,
                'intervention_submitted',
                fn (string $locale) => [
                    'technician' => $technician?->name ?? '',
                    'title' => \App\Support\MessageText::field($intervention, 'title', $locale),
                    // what the technician reported: finished work is "Completed" (it waits for validation)
                    'status' => \App\Support\MessageText::word('status', $intervention->status === Intervention::PENDING_VALIDATION ? 'COMPLETED' : $intervention->status, $locale),
                ],
                ['type' => 'intervention', 'intervention_id' => $intervention->id, 'important' => '1'],
                'intervention',
                true
            );
        }
    }

    protected function notifyAssignedUser(?User $user, Intervention $intervention): void
    {
        // Someone who takes the task themselves does not need a push about it
        if (!$user || (int) $user->id === (int) auth('sanctum')->id()) {
            return;
        }

        $this->pushNotificationService->notifyUser(
            $user,
            'new_assignment',
            fn (string $locale) => ['title' => \App\Support\MessageText::field($intervention, 'title', $locale)],
            ['type' => 'intervention', 'intervention_id' => $intervention->id],
            'intervention'
        );
    }

    public function sendReport($id, \App\Services\InterventionReportService $reports)
    {
        try {
            $intervention = Intervention::with(['building.syndic', 'syndic', 'professional', 'documents'])->findOrFail($id);
            $result = $reports->send($intervention);

            if (empty($result['sent'])) {
                return response()->json([
                    'message' => __('Failed to send report'),
                    'error' => $result['failed'][0]['error'] ?? __('Unknown error'),
                    'failed' => $result['failed'],
                ], 500);
            }

            return response()->json([
                'message' => __('Report sent successfully'),
                'recipients' => $result['sent'],
                'failed' => $result['failed'],
            ]);
        } catch (\Exception $e) {
            \Illuminate\Support\Facades\Log::error("Email sending failure: " . $e->getMessage());
            return response()->json([
                'message' => __('Failed to send report'),
                'error' => $e->getMessage()
            ], 500);
        }
    }
}
