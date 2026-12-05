<?php

namespace Tests\Feature;

use App\Models\User;
use Database\Seeders\ChangeUserPasswordSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use RuntimeException;
use Tests\TestCase;

class ChangeUserPasswordSeederTest extends TestCase
{
    use RefreshDatabase;

    protected function tearDown(): void
    {
        putenv('NEW_PASSWORD');
        putenv('USER_EMAIL');
        parent::tearDown();
    }

    private function user(string $email, string $role = 'ADMIN'): User
    {
        return User::create(['name' => 'U', 'email' => $email, 'password' => 'oldpassword', 'role' => $role, 'status' => 'APPROVED']);
    }

    public function test_it_changes_only_the_password_of_the_default_user(): void
    {
        $najdi = $this->user(ChangeUserPasswordSeeder::DEFAULT_EMAIL);
        $other = $this->user('other@test.com', 'SUPERADMIN');
        $najdi->createToken('web');

        putenv('NEW_PASSWORD=NewSecret1');
        $this->seed(ChangeUserPasswordSeeder::class);

        $najdi->refresh();
        $this->assertTrue(Hash::check('NewSecret1', $najdi->password));
        $this->assertSame('ADMIN', $najdi->role);
        $this->assertSame('APPROVED', $najdi->status);
        $this->assertSame(0, $najdi->tokens()->count());
        $this->assertTrue(Hash::check('oldpassword', $other->refresh()->password));
    }

    public function test_user_email_picks_another_user(): void
    {
        $other = $this->user('other@test.com');

        putenv('NEW_PASSWORD=NewSecret1');
        putenv('USER_EMAIL=other@test.com');
        $this->seed(ChangeUserPasswordSeeder::class);

        $this->assertTrue(Hash::check('NewSecret1', $other->refresh()->password));
    }

    public function test_it_refuses_without_a_password(): void
    {
        $najdi = $this->user(ChangeUserPasswordSeeder::DEFAULT_EMAIL);

        $this->expectException(RuntimeException::class);
        try {
            $this->seed(ChangeUserPasswordSeeder::class);
        } finally {
            $this->assertTrue(Hash::check('oldpassword', $najdi->refresh()->password));
        }
    }

    public function test_it_reads_the_password_from_config_when_not_passed_inline(): void
    {
        $najdi = $this->user(ChangeUserPasswordSeeder::DEFAULT_EMAIL);
        config(['app.password_seeder.password' => 'FromDotEnv1']);

        $this->seed(ChangeUserPasswordSeeder::class);

        $this->assertTrue(Hash::check('FromDotEnv1', $najdi->refresh()->password));
    }

    public function test_it_refuses_an_unknown_email(): void
    {
        putenv('NEW_PASSWORD=NewSecret1');
        putenv('USER_EMAIL=nobody@test.com');

        $this->expectException(RuntimeException::class);
        $this->seed(ChangeUserPasswordSeeder::class);
    }
}
