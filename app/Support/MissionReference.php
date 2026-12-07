<?php

namespace App\Support;

/**
 * Finds the customer's job reference in a mission e-mail (subject, body, or the value the AI read), for the
 * "Report Vanakel Group <reference>" PDF.
 *
 * Syndics and managers use different formats, so several are understood:
 *   - job numbers with a known prefix: AO-3008, INT 12, QUE_29 (shown as AO-3008, INT-12, QUE-29)
 *   - order numbers like O261234 (O + year + number)
 *   - a labelled reference: "Réf. : 2026/1234", "Notre référence : ABC-123", "Uw ref.: 45001234",
 *     "Referentie: W-889", "Dossier n° 7781", "Bon de commande 4500123", "Werkbon: 12-778", "Order #A-55"
 *
 * Known prefixes win over labels (a label can sit on a phone number or a date), and the AI's own value is only
 * kept when it looks like a reference (it sometimes answers "N/A" or repeats the prompt).
 */
final class MissionReference
{
    /** The job numbers seen in real mission mail. */
    private const KNOWN = [
        '/\b(AO|INT|QUE)[\s\-_]?(\d{2,8})\b/i',
        '/\b(O2\d{3,8})\b/',
    ];

    /** "label [n°] [:] VALUE" in French, Dutch and English. */
    private const LABELLED = '/(?<![\p{L}])(?:'
        . 'n(?:o|°|º|r)\.?\s*(?:de\s+)?(?:r[ée]f[ée]rence|r[ée]f|dossier|commande|intervention)'
        . '|(?:notre|votre|v\/|n\/)\s*r[ée]f(?:[ée]rence)?'
        . '|(?:uw|onze|ons)\s+(?:ref(?:erentie)?|kenmerk)'
        . '|r[ée]f[ée]rence|referentie|reference|kenmerk|r[ée]f|ref'
        . '|dossier|bon\s+de\s+commande|ordre\s+de\s+travail|commande'
        . '|werkbon|bestelbon|bestelling|opdracht(?:nummer)?|dossiernummer'
        . '|work\s*order|purchase\s+order|order|job|ticket'
        . ')\b\.?\s*(?:n(?:o|°|º|r)\.?|num[ée]ro|nummer|number)?\s*[:#]?\s*'
        . '([A-Z0-9][A-Z0-9\-\/\._]{1,30}[A-Z0-9])/iu';

    /** Answers that mean "no reference". */
    private const EMPTY = ['n/a', 'na', 'none', 'null', 'unknown', 'not found', 'not provided', 'aucune', 'aucun', 'inconnu', 'geen', 'onbekend', '-'];

    /**
     * The best reference for a mission: a known job number (in the AI's value, then the given texts), else the AI's
     * value when it looks like a reference, else a labelled reference in the texts.
     */
    public static function best(?string $aiValue, ?string ...$texts): ?string
    {
        foreach ([$aiValue, ...$texts] as $text) {
            if ($known = self::known($text)) {
                return $known;
            }
        }

        if ($clean = self::clean($aiValue)) {
            return $clean;
        }

        foreach ($texts as $text) {
            if ($labelled = self::labelled($text)) {
                return $labelled;
            }
        }

        return null;
    }

    /** A reference from the texts only (no AI value): used to fill in missions saved before this existed. */
    public static function extract(?string ...$texts): ?string
    {
        return self::best(null, ...$texts);
    }

    /** The first known job number in [text], in its display form ("ao 3008" => "AO-3008"). */
    public static function known(?string $text): ?string
    {
        if (!$text) {
            return null;
        }
        if (preg_match(self::KNOWN[0], $text, $m)) {
            return strtoupper($m[1]) . '-' . $m[2];
        }
        if (preg_match(self::KNOWN[1], $text, $m)) {
            return strtoupper($m[1]);
        }

        return null;
    }

    /** The value after a "Réf." / "Referentie" / "Order" label, when it has a digit in it. */
    public static function labelled(?string $text): ?string
    {
        if (!$text || !preg_match_all(self::LABELLED, $text, $matches, PREG_OFFSET_CAPTURE)) {
            return null;
        }
        foreach ($matches[1] as [$value, $offset]) {
            // "0475 12 34 56": a number written in spaced groups (a phone number) is cut at the first space
            if (preg_match('/^\s\d{2}\b/', substr($text, $offset + strlen($value), 4))) {
                continue;
            }
            $value = rtrim($value, '.-/_');
            if (self::looksLikeReference($value)) {
                return $value;
            }
        }

        return null;
    }

    /** The AI's value without its label ("Réf: AO-12" => "AO-12"), or null when it is no reference. */
    public static function clean(?string $value): ?string
    {
        $value = trim(preg_replace('/\s+/u', ' ', (string) $value));
        if ($value === '' || in_array(mb_strtolower($value), self::EMPTY, true)) {
            return null;
        }
        if ($known = self::known($value)) {
            return $known;
        }
        if ($labelled = self::labelled($value)) {
            return $labelled;
        }

        $value = trim($value, " \t:#.");

        return self::looksLikeReference($value) && mb_strlen($value) <= 40 && !str_contains($value, ' ') ? $value : null;
    }

    /** Has a digit, and is not a date or a phone number. */
    private static function looksLikeReference(string $value): bool
    {
        if (!preg_match('/\d/', $value) || mb_strlen($value) < 2) {
            return false;
        }
        // 12/03/2026, 2026-03-12
        if (preg_match('/^\d{1,4}[\/\-.]\d{1,2}[\/\-.]\d{1,4}$/', $value)) {
            return false;
        }
        // Belgian phone numbers: 0475123456, 02.426.24.14, +32...
        $digits = preg_replace('/\D/', '', $value);
        if (preg_match('/^(\+?32|0)[\d\-\/.]+$/', $value) && strlen($digits) >= 9 && strlen($digits) <= 11) {
            return false;
        }
        return true;
    }
}
