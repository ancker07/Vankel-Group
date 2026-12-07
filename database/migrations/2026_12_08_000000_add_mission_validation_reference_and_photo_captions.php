<?php

use App\Support\MissionReference;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Admin validation of finished work, the customer's reference on the report, and a caption per photo.
     *
     *  - interventions.reference: the job reference from the mission's e-mail ("Report Vanakel Group <reference>")
     *  - interventions.approved_at / approved_by: when and by whom the admin validated the technician's work
     *  - documents.caption: the text shown under a photo in the PDF report
     *
     * Existing data: missions without a reference get one from their e-mail, interventions take their mission's,
     * and work a technician already sent in that no admin has checked yet (COMPLETED + submitted_at) now waits
     * for validation (PENDING_VALIDATION), so it shows up in the admin's review queue.
     */
    public function up(): void
    {
        Schema::table('interventions', function (Blueprint $table) {
            $table->string('reference')->nullable()->index();
            $table->timestamp('approved_at')->nullable();
            // a plain id, no foreign key: adding one makes SQLite rebuild the table, and dropping the old copy would
            // clear assignments.intervention_id (ON DELETE SET NULL). Users are only soft-deleted anyway.
            $table->unsignedBigInteger('approved_by')->nullable()->index();
        });

        Schema::table('documents', function (Blueprint $table) {
            $table->text('caption')->nullable();
        });

        // 1. missions from an e-mail that have no reference yet
        DB::table('missions')
            ->whereNull('reference')
            ->whereNotNull('source_message_id')
            ->orderBy('id')
            ->select(['id', 'source_message_id', 'title'])
            ->chunk(200, function ($missions) {
                foreach ($missions as $mission) {
                    $email = DB::table('emails')->where('message_id', $mission->source_message_id)->first(['subject', 'body_text']);
                    $reference = MissionReference::extract($email->subject ?? null, $mission->title, $email->body_text ?? null);
                    if ($reference) {
                        DB::table('missions')->where('id', $mission->id)->update(['reference' => $reference]);
                    }
                }
            });

        // 2. interventions take the reference of the mission they were made from
        DB::table('assignments')
            ->whereNotNull('mission_id')
            ->select(['intervention_id', 'mission_id'])
            ->orderBy('id')
            ->chunk(500, function ($links) {
                foreach ($links as $link) {
                    $reference = DB::table('missions')->where('id', $link->mission_id)->value('reference');
                    if ($reference) {
                        DB::table('interventions')->where('id', $link->intervention_id)->whereNull('reference')
                            ->update(['reference' => MissionReference::clean($reference) ?? $reference]);
                    }
                }
            });

        // 3. finished work that is still waiting for the admin's check
        DB::table('interventions')
            ->where('status', 'COMPLETED')
            ->whereNotNull('submitted_at')
            ->update(['status' => 'PENDING_VALIDATION', 'completed_at' => null]);
    }

    public function down(): void
    {
        DB::table('interventions')
            ->where('status', 'PENDING_VALIDATION')
            ->update(['status' => 'COMPLETED', 'completed_at' => DB::raw('COALESCE(submitted_at, updated_at)')]);

        Schema::table('documents', function (Blueprint $table) {
            $table->dropColumn('caption');
        });

        Schema::table('interventions', function (Blueprint $table) {
            $table->dropIndex(['reference']);
            $table->dropIndex(['approved_by']);
            $table->dropColumn(['reference', 'approved_at', 'approved_by']);
        });
    }
};
