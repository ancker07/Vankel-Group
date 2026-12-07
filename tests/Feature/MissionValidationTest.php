<?php

namespace Tests\Feature;

use App\Models\Assignment;
use App\Models\Building;
use App\Models\Email;
use App\Models\Intervention;
use App\Models\Mission;
use App\Models\User;
use App\Services\AiService;
use App\Services\EmailIngestionService;
use App\Services\NotificationService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Laravel\Sanctum\Sanctum;
use Mockery;
use Tests\TestCase;

/**
 * Technician finishes -> "Send to Admin" -> Pending Validation (admin's review queue) -> the admin reviews / edits ->
 * approves -> Completed ("Done"). Plus the report's reference and the photo captions.
 */
class MissionValidationTest extends TestCase
{
    use RefreshDatabase;

    /** @var array<int, array{token: string, title: string, body: string}> */
    private array $pushes = [];
    private User $technician;
    private User $admin;
    private User $syndic;
    private Intervention $intervention;

    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake('public');
        $this->pushes = [];
        $service = Mockery::mock(NotificationService::class)->makePartial();
        $service->shouldReceive('sendNotification')->andReturnUsing(function ($token, $title, $body) {
            $this->pushes[] = ['token' => $token, 'title' => $title, 'body' => $body];

            return true;
        });
        $this->app->instance(NotificationService::class, $service);

        $this->technician = User::create(['name' => 'Tom', 'email' => 'tom@test.be', 'password' => 'password123', 'role' => 'PROFESSIONAL',
            'status' => 'APPROVED', 'locale' => 'nl', 'fcm_token' => 'tech-token']);
        $this->admin = User::create(['name' => 'Ada', 'email' => 'ada@test.be', 'password' => 'password123', 'role' => 'ADMIN',
            'status' => 'APPROVED', 'locale' => 'fr', 'fcm_token' => 'admin-token']);
        $this->syndic = User::create(['name' => 'Syn', 'email' => 'syn@test.be', 'password' => 'password123', 'role' => 'SYNDIC',
            'status' => 'APPROVED', 'locale' => 'fr', 'fcm_token' => 'syndic-token']);
        // the syndic's company record shares its id with the syndic's account (see InterventionReportService)
        \App\Models\Syndic::create(['id' => $this->syndic->id, 'company_name' => 'Syn SRL']);
        $building = Building::create(['address' => 'Rue de la Loi 67']);
        $this->intervention = Intervention::create(['building_id' => $building->id, 'title' => 'Fuite', 'title_nl' => 'Lek',
            'description' => 'Fuite sous l\'évier', 'status' => 'PENDING', 'pro_id' => $this->technician->id,
            'syndic_id' => $this->syndic->id, 'reference' => 'AO-3008']);
        Assignment::record($this->intervention->id, null, $this->technician->id, null);
    }

    private function save(array $fields)
    {
        return $this->post("/api/interventions/{$this->intervention->id}", ['_method' => 'PUT'] + $fields, ['Accept' => 'application/json']);
    }

    private function approve(array $fields = [])
    {
        return $this->post("/api/interventions/{$this->intervention->id}/approve", $fields, ['Accept' => 'application/json']);
    }

    private function sendToAdmin(): void
    {
        Sanctum::actingAs($this->technician);
        $this->save(['save_mode' => 'SUBMIT', 'status' => 'COMPLETED', 'admin_feedback' => 'Siphon remplacé'])->assertOk();
        $this->pushes = [];
    }

    public function test_send_to_admin_puts_finished_work_in_the_review_queue_not_done(): void
    {
        Sanctum::actingAs($this->technician);

        $this->save(['save_mode' => 'SUBMIT', 'status' => 'COMPLETED', 'admin_feedback' => 'Siphon remplacé'])
            ->assertOk()
            ->assertJsonPath('intervention.status', 'PENDING_VALIDATION');

        $fresh = $this->intervention->fresh();
        $this->assertSame('PENDING_VALIDATION', $fresh->status);
        $this->assertNull($fresh->completed_at, 'not done before the admin approves');
        $this->assertNotNull($fresh->submitted_at);
        $this->assertNotContains('syndic-token', array_column($this->pushes, 'token'), 'the syndic hears about it once it is approved');
        $this->assertContains('admin-token', array_column($this->pushes, 'token'));

        // it is in the admin's queue
        Sanctum::actingAs($this->admin);
        $row = collect($this->getJson('/api/interventions')->assertOk()->json())->firstWhere('id', $this->intervention->id);
        $this->assertSame('PENDING_VALIDATION', $row['status']);
        $this->assertSame('Tom', $row['submitter']['name']);
    }

    public function test_a_technician_save_with_completed_also_waits_for_validation(): void
    {
        Sanctum::actingAs($this->technician);

        // an older app version / a queued save without "SUBMIT"
        $this->save(['save_mode' => 'NONE', 'status' => 'COMPLETED'])->assertOk()->assertJsonPath('intervention.status', 'PENDING_VALIDATION');
        $this->assertNotNull($this->intervention->fresh()->submitted_at);
    }

    public function test_the_technician_cannot_change_it_while_it_waits(): void
    {
        $this->sendToAdmin();

        $this->post("/api/interventions/{$this->intervention->id}", ['_method' => 'PUT', 'admin_feedback' => 'changed'],
            ['Accept' => 'application/json', 'Accept-Language' => 'fr'])
            ->assertForbidden()
            ->assertJsonPath('message', "Ce travail attend la validation de l'admin. Seul un administrateur peut le modifier.");
        $this->assertSame('Siphon remplacé', $this->intervention->fresh()->admin_feedback);
    }

    public function test_the_admin_can_edit_the_submission_and_it_stays_in_the_queue(): void
    {
        $this->sendToAdmin();
        Sanctum::actingAs($this->admin);

        $this->save(['save_mode' => 'NONE', 'status' => 'PENDING_VALIDATION', 'admin_feedback' => 'Siphon remplacé, joint refait', 'reference' => ' AO-3009 '])
            ->assertOk()->assertJsonPath('intervention.status', 'PENDING_VALIDATION');

        $fresh = $this->intervention->fresh();
        $this->assertSame('Siphon remplacé, joint refait', $fresh->admin_feedback);
        $this->assertSame('AO-3009', $fresh->reference);
        $this->assertNotNull($fresh->submitted_at, 'still waiting for the approval');
        $this->assertNull($fresh->approved_at);
    }

    public function test_approving_marks_it_done_with_the_admins_edits_and_tells_the_technician(): void
    {
        $this->sendToAdmin();
        $photo = $this->intervention->documents()->create(['file_path' => 'photos/a.jpg', 'file_name' => 'a.jpg', 'file_type' => 'image/jpeg', 'caption' => 'avant']);
        Sanctum::actingAs($this->admin);

        $this->approve([
            'admin_feedback' => 'Siphon remplacé. Test d\'étanchéité OK.',
            'reference' => 'AO-3008/B',
            'document_captions' => [$photo->id => '  Siphon   neuf  '],
        ])->assertOk()
            ->assertJsonPath('intervention.status', 'COMPLETED')
            ->assertJsonPath('intervention.approver.name', 'Ada')
            ->assertJsonPath('already_approved', false);

        $fresh = $this->intervention->fresh();
        $this->assertSame('COMPLETED', $fresh->status);
        $this->assertNotNull($fresh->completed_at);
        $this->assertNotNull($fresh->approved_at);
        $this->assertSame($this->admin->id, (int) $fresh->approved_by);
        $this->assertNull($fresh->submitted_at, 'out of the review queue');
        $this->assertSame('Siphon remplacé. Test d\'étanchéité OK.', $fresh->admin_feedback);
        $this->assertSame('AO-3008/B', $fresh->reference);
        $this->assertSame('Siphon neuf', $photo->fresh()->caption);

        $push = collect($this->pushes)->firstWhere('token', 'tech-token');
        $this->assertNotNull($push, 'the technician is told');
        $this->assertSame('Verslag goedgekeurd', $push['title']); // in the technician's language (Dutch)
        $this->assertStringContainsString('Lek', $push['body']);
        $this->assertContains('syndic-token', array_column($this->pushes, 'token'), 'now the syndic hears it is done');
    }

    public function test_approval_is_safe_to_repeat_and_only_for_work_waiting_for_validation(): void
    {
        Sanctum::actingAs($this->admin);
        $this->approve()->assertStatus(422); // still in progress: nothing to approve
        $this->assertSame('PENDING', $this->intervention->fresh()->status);

        $this->sendToAdmin();
        Sanctum::actingAs($this->admin);
        $this->approve()->assertOk();
        $this->approve()->assertOk()->assertJsonPath('already_approved', true); // the answer was lost: done, again
    }

    public function test_only_reviewers_can_approve(): void
    {
        $this->sendToAdmin();
        Sanctum::actingAs($this->technician);

        $this->approve()->assertForbidden();
        $this->assertSame('PENDING_VALIDATION', $this->intervention->fresh()->status);
    }

    public function test_the_admin_can_send_it_back_to_the_technician(): void
    {
        $this->sendToAdmin();
        Sanctum::actingAs($this->admin);

        $this->save(['save_mode' => 'NONE', 'status' => 'PENDING', 'admin_feedback' => 'Photo manquante'])->assertOk();

        $fresh = $this->intervention->fresh();
        $this->assertSame('PENDING', $fresh->status);
        $this->assertNull($fresh->submitted_at);
        $this->assertNull($fresh->approved_at);

        // the technician can work on it again
        Sanctum::actingAs($this->technician);
        $this->save(['save_mode' => 'SUBMIT', 'status' => 'COMPLETED'])->assertOk()->assertJsonPath('intervention.status', 'PENDING_VALIDATION');
    }

    public function test_an_admin_save_from_pending_validation_to_completed_counts_as_the_approval(): void
    {
        $this->sendToAdmin();
        Sanctum::actingAs($this->admin);

        // the website approves with its normal save
        $this->save(['status' => 'COMPLETED'])->assertOk();

        $fresh = $this->intervention->fresh();
        $this->assertSame('COMPLETED', $fresh->status);
        $this->assertNotNull($fresh->approved_at);
        $this->assertNull($fresh->submitted_at);
        $this->assertContains('tech-token', array_column($this->pushes, 'token'));
    }

    public function test_each_photo_keeps_its_own_caption(): void
    {
        Sanctum::actingAs($this->technician);

        $this->save([
            'save_mode' => 'SUBMIT', 'status' => 'COMPLETED',
            'photos' => [UploadedFile::fake()->image('scaled_1.jpg'), UploadedFile::fake()->image('scaled_2.jpg'), UploadedFile::fake()->image('scaled_3.jpg')],
            'photo_captions' => ['scaled_1.jpg' => 'Fuite avant réparation', 'scaled_3.jpg' => 'Après'],
        ])->assertOk();

        $captions = $this->intervention->fresh()->documents()->orderBy('id')->pluck('caption', 'file_name')->all();
        $this->assertSame(['scaled_1.jpg' => 'Fuite avant réparation', 'scaled_2.jpg' => null, 'scaled_3.jpg' => 'Après'], $captions);
    }

    public function test_captions_can_only_change_this_interventions_photos(): void
    {
        $other = Intervention::create(['building_id' => $this->intervention->building_id, 'title' => 'x', 'description' => 'd', 'status' => 'PENDING']);
        $foreign = $other->documents()->create(['file_path' => 'p/b.jpg', 'file_name' => 'b.jpg', 'file_type' => 'image/jpeg', 'caption' => 'keep']);
        $own = $this->intervention->documents()->create(['file_path' => 'p/a.jpg', 'file_name' => 'a.jpg', 'file_type' => 'image/jpeg', 'caption' => 'old']);
        Sanctum::actingAs($this->admin);

        $this->save(['save_mode' => 'NONE', 'document_captions' => [$foreign->id => 'hacked', $own->id => '']])->assertOk();

        $this->assertSame('keep', $foreign->fresh()->caption);
        $this->assertNull($own->fresh()->caption, 'an empty caption removes it');
    }

    public function test_the_intervention_takes_the_reference_of_its_mission(): void
    {
        $building = Building::create(['address' => 'Avenue Louise 1']);
        $mission = Mission::create(['building_id' => $building->id, 'title' => 'Chaudière', 'description' => 'En panne', 'status' => 'PENDING',
            'requested_by' => 'SYNDIC', 'reference' => 'Réf: que 0042']);
        Sanctum::actingAs($this->admin);

        $this->postJson("/api/missions/{$mission->id}/approve", ['assigned_user_id' => $this->technician->id])
            ->assertOk()->assertJsonPath('intervention.reference', 'QUE-0042');
    }

    public function test_ingestion_finds_the_reference_when_the_ai_has_none(): void
    {
        $email = Email::create(['message_id' => 'ref-1', 'from_address' => 'gestion@syndic.be', 'subject' => 'Demande d\'intervention - Notre réf. : 2026/1187',
            'body_text' => 'Merci d\'intervenir rue Haute 5.', 'received_at' => now()]);
        $ai = Mockery::mock(AiService::class);
        $ai->shouldReceive('extractEmailData')->andReturn([
            'classification' => 'MISSION', 'confidence' => 0.9, 'reasons' => ['ok'],
            'mission' => ['title' => 'Fuite', 'description' => 'Fuite', 'reference' => 'N/A',
                'address' => ['raw' => 'Rue Haute 5, Bruxelles', 'street' => 'Rue Haute', 'number' => '5', 'city' => 'Bruxelles']],
        ]);
        $notifications = Mockery::mock(NotificationService::class);
        $notifications->shouldReceive('notifyNewMission')->andReturnNull();

        (new EmailIngestionService($ai, $notifications))->ingest($email);

        $this->assertSame('2026/1187', Mission::first()->reference);
    }

    public function test_the_mail_attaches_the_named_report_once_and_not_the_photos_again(): void
    {
        $this->intervention->update(['created_at' => now()->subHour()]);
        foreach (['photos/a.jpg' => 'image/jpeg', 'documents/Rapport_Vanakel_Group_AO-3008.pdf' => 'application/pdf'] as $path => $type) {
            Storage::disk('public')->put($path, 'x');
            $this->intervention->documents()->create(['file_path' => $path, 'file_name' => basename($path), 'file_type' => $type]);
        }

        $names = array_map(fn ($a) => $a->as, (new \App\Mail\InterventionReportMail($this->intervention->fresh()->load(['building', 'documents']), 'fr'))->attachments());

        $this->assertSame(['Rapport_Vanakel_Group_AO-3008.pdf'], $names, 'the PDF already shows the photos with their captions');
    }

    public function test_the_work_date_is_when_the_technician_finished_not_when_the_admin_approved(): void
    {
        $this->sendToAdmin();
        $this->intervention->update(['submitted_at' => now()->subDays(2)]);
        Sanctum::actingAs($this->admin);

        $this->approve()->assertOk();

        $this->assertTrue(\Carbon\Carbon::parse($this->intervention->fresh()->completed_at)->isSameDay(now()->subDays(2)));
    }
}
