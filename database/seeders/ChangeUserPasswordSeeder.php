<?php

namespace Database\Seeders;

use App\Models\User;
use Illuminate\Database\Seeder;
use RuntimeException;

/**
 * Changes ONE user's password and nothing else (role, status, data stay as they are).
 * The password never lives in git. Either keep it in the server's .env (NEW_PASSWORD=..., optional USER_EMAIL=...)
 * and run:
 *
 *   php artisan db:seed --class=ChangeUserPasswordSeeder --force
 *
 * or pass it for one run (this wins over .env):
 *
 *   NEW_PASSWORD='...' USER_EMAIL=someone@example.com php artisan db:seed --class=ChangeUserPasswordSeeder --force
 *
 * Not called from DatabaseSeeder: run it on purpose only.
 */
class ChangeUserPasswordSeeder extends Seeder
{
    public const DEFAULT_EMAIL = 'Najdi@vanakelgroup.be';

    public function run(): void
    {
        $email = trim((string) (getenv('USER_EMAIL') ?: config('app.password_seeder.email') ?: self::DEFAULT_EMAIL));
        $password = (string) (getenv('NEW_PASSWORD') ?: config('app.password_seeder.password'));

        if (mb_strlen($password) < 8) {
            throw new RuntimeException('Set NEW_PASSWORD (at least 8 characters) in .env or on the command line. Nothing was changed.');
        }

        $user = User::where('email', $email)->first();
        if (! $user) {
            throw new RuntimeException("No user with email {$email}. Nothing was changed.");
        }

        // Plain text on purpose: the model's 'hashed' cast hashes it on save.
        $user->password = $password;
        $user->save();

        // Log out the old sessions so only the new password works.
        $user->tokens()->delete();

        $this->command?->info("Password changed for {$user->email} ({$user->role}). Old logins were signed out.");
    }
}
