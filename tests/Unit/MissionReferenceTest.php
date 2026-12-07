<?php

namespace Tests\Unit;

use App\Support\MissionReference;
use PHPUnit\Framework\TestCase;

/** The customer's job reference is read from mission e-mails in several formats. */
class MissionReferenceTest extends TestCase
{
    public function test_known_job_numbers_in_any_spelling(): void
    {
        $this->assertSame('AO-3008', MissionReference::extract('RE: AO-3008 - Fuite toiture'));
        $this->assertSame('AO-3008', MissionReference::extract('Demande ao 3008 urgente'));
        $this->assertSame('INT-12', MissionReference::extract('TR: INT_12 Porte de garage'));
        $this->assertSame('QUE-0029', MissionReference::extract('QUE-0029'), 'leading zeros stay as the customer wrote them');
        $this->assertSame('O261234', MissionReference::extract('Bon O261234 – chaudière'));
        $this->assertSame('O2701234', MissionReference::extract('Order O2701234'), 'next year\'s order numbers too');
    }

    public function test_labelled_references_in_french_dutch_and_english(): void
    {
        $this->assertSame('2026/1234', MissionReference::extract("Bonjour,\nRéf. : 2026/1234\nMerci"));
        $this->assertSame('ABC-123', MissionReference::extract('Notre référence : ABC-123'));
        $this->assertSame('45001234', MissionReference::extract('Uw ref.: 45001234'));
        $this->assertSame('W-889', MissionReference::extract('Referentie: W-889'));
        $this->assertSame('7781', MissionReference::extract('Dossier n° 7781 - infiltration'));
        $this->assertSame('4500123', MissionReference::extract('Bon de commande 4500123'));
        $this->assertSame('12-778', MissionReference::extract('Werkbon: 12-778'));
        $this->assertSame('A-55', MissionReference::extract('Work order #A-55'));
        $this->assertSame('VG-2026-17', MissionReference::extract('N° de dossier : VG-2026-17.'));
    }

    public function test_known_job_numbers_win_over_labels(): void
    {
        $this->assertSame('AO-3008', MissionReference::extract('Réf. 2026/99', 'Subject AO-3008'));
    }

    public function test_things_that_are_not_references(): void
    {
        $this->assertNull(MissionReference::extract('RE: LOI 67 - Demande d\'intervention'), 'an address is no reference');
        $this->assertNull(MissionReference::extract('Ref: 12/03/2026'), 'a date');
        $this->assertNull(MissionReference::extract('Référence : 0475 12 34 56'), 'a phone number');
        $this->assertNull(MissionReference::extract('Référence : voir ci-dessous'), 'no digit');
        $this->assertNull(MissionReference::extract(null, '', 'Bonjour, merci de passer.'));
        $this->assertNull(MissionReference::extract('Ordre de travail pour la commune 1150'), 'a postcode');
    }

    public function test_the_ai_value_is_cleaned_and_only_kept_when_it_looks_like_a_reference(): void
    {
        $this->assertSame('AO-12', MissionReference::best('Réf: AO 12', 'subject'));
        $this->assertSame('ZX-9981', MissionReference::best('ZX-9981', 'no ref here'));
        $this->assertSame('2026/55', MissionReference::best('N/A', 'Réf. 2026/55'), '"N/A" means none: the e-mail text is used');
        $this->assertSame('2026/55', MissionReference::best('Reference number if found', 'Réf. 2026/55'));
        $this->assertNull(MissionReference::best('not found', 'nothing'));
        $this->assertSame('QUE-77', MissionReference::best('77881', 'QUE-77 in subject'), 'a known job number beats the AI guess');
    }
}
