<?php

namespace Tests\Feature;

use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/** The data that exists before the update: references filled in, unchecked work moved to the review queue. */
class MissionValidationMigrationTest extends TestCase
{
    use RefreshDatabase;

    private const MIGRATION = 'database/migrations/2026_12_08_000000_add_mission_validation_reference_and_photo_captions.php';

    public function test_existing_data_is_brought_up_to_date(): void
    {
        $this->artisan('migrate:rollback', ['--path' => self::MIGRATION])->assertSuccessful();

        $now = now();
        $userId = DB::table('users')->insertGetId(['name' => 'Tom', 'email' => 't@t.be', 'password' => 'x', 'role' => 'PROFESSIONAL', 'created_at' => $now, 'updated_at' => $now]);
        $buildingId = DB::table('buildings')->insertGetId(['address' => 'Rue 1', 'created_at' => $now, 'updated_at' => $now]);
        DB::table('emails')->insert(['message_id' => 'm-1', 'from_address' => 'a@b.be', 'subject' => 'TR: INT-0451 Porte de garage', 'body_text' => 'x', 'received_at' => $now, 'created_at' => $now, 'updated_at' => $now]);
        $missionId = DB::table('missions')->insertGetId(['title' => 'Porte', 'description' => 'd', 'status' => 'APPROVED', 'requested_by' => 'SYNDIC',
            'source_type' => 'EMAIL', 'source_message_id' => 'm-1', 'created_at' => $now, 'updated_at' => $now]);
        $row = fn (array $extra) => DB::table('interventions')->insertGetId($extra + ['building_id' => $buildingId, 'title' => 't', 'description' => 'd',
            'created_at' => $now, 'updated_at' => $now]);
        $fromMission = $row(['status' => 'PENDING']);
        $unchecked = $row(['status' => 'COMPLETED', 'completed_at' => $now, 'submitted_at' => $now, 'submitted_by' => $userId]);
        $checked = $row(['status' => 'COMPLETED', 'completed_at' => $now]);
        DB::table('assignments')->insert(['intervention_id' => $fromMission, 'mission_id' => $missionId, 'user_id' => $userId, 'assigned_at' => $now, 'created_at' => $now, 'updated_at' => $now]);

        $this->artisan('migrate', ['--path' => self::MIGRATION])->assertSuccessful();

        $this->assertSame('INT-0451', DB::table('missions')->where('id', $missionId)->value('reference'));
        $this->assertSame('INT-0451', DB::table('interventions')->where('id', $fromMission)->value('reference'));
        $this->assertSame('PENDING_VALIDATION', DB::table('interventions')->where('id', $unchecked)->value('status'));
        $this->assertNull(DB::table('interventions')->where('id', $unchecked)->value('completed_at'));
        $this->assertSame('COMPLETED', DB::table('interventions')->where('id', $checked)->value('status'), 'work an admin already checked stays done');
    }
}
