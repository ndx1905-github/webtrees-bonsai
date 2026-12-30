<?php

declare(strict_types=1);

namespace Bonsai;

use Fisharebest\Webtrees\Auth;
use Fisharebest\Webtrees\Date;
use Fisharebest\Webtrees\Fact;
use Fisharebest\Webtrees\Family;
use Fisharebest\Webtrees\Http\Exceptions\HttpAccessDeniedException;
use Fisharebest\Webtrees\Http\Exceptions\HttpBadRequestException;
use Fisharebest\Webtrees\I18N;
use Fisharebest\Webtrees\Individual;
use Fisharebest\Webtrees\Registry;

use function array_key_exists;
use function implode;
use function in_array;
use function preg_match;
use function preg_quote;
use function preg_replace;
use function preg_split;
use function str_replace;

/**
 * Every change that Bonsai makes to the notes and events of a person.
 *
 * All of them go through the webtrees methods, so that the access rules, the approval of changes
 * and the change log apply. What the forms do not show, such as the sources, is kept.
 */
final class PersonEditor
{
    /** Events that can be added. The first ones happen only once. */
    public const array ONCE     = ['BIRT', 'BAPM', 'DEAT', 'BURI', 'CREM'];
    public const array PERSONAL = ['BIRT', 'BAPM', 'EDUC', 'GRAD', 'OCCU', 'RESI', 'EMIG', 'IMMI', 'NATU', 'RETI', 'DEAT', 'BURI', 'CREM'];
    public const array FAMILY   = ['MARR', 'DIV'];

    /** Events that are also described by some words, such as the name of a trade. */
    public const array WITH_VALUE = ['EDUC', 'GRAD', 'OCCU'];

    private const array MILITARY = ['INDI:' . WarPresenter::TAG, 'INDI:_MILI'];

    private const array ALWAYS = ['BIRT', 'BAPM', 'CHR', 'DEAT', 'BURI', 'CREM', 'MARR', 'DIV'];

    public function __construct(private readonly Individual $person)
    {
    }

    public function saveNote(string $id, string $text): void
    {
        $text = Registry::elementFactory()->make('INDI:NOTE')->canonical($text);
        $fact = $id === '' ? null : $this->fact($this->person, $id);

        // Text like "@X1@" would be a link to another record.
        if ($text === '' || preg_match('/^@[^@]*@/', $text) === 1 || ($fact !== null && !self::isOwnNote($fact))) {
            throw new HttpBadRequestException();
        }

        $this->save($this->person, $fact, self::withValue($fact === null ? '1 NOTE' : $fact->gedcom(), $text));
    }

    /**
     * @param string               $xref   The person, or one of their marriages
     * @param string               $id     The event to change, or an empty text for a new one
     * @param array<string,string> $values title, value, date, place, note; for a step of a war journey, also kind, unit
     *                                     and cert
     */
    public function saveEvent(string $xref, string $id, string $tag, array $values): void
    {
        $record = $this->record($xref);
        $fact   = $id === '' ? null : $this->fact($record, $id);
        $known  = $record instanceof Family ? self::FAMILY : self::PERSONAL;

        if ($fact === null && $tag !== 'EVEN' && $tag !== WarPresenter::TAG && !in_array($tag, $known, true)) {
            throw new HttpBadRequestException();
        }

        $gedcom = $fact === null ? '1 ' . $tag : $fact->gedcom();
        $name   = $fact === null ? $record->tag() . ':' . $tag : $fact->tag();
        $clean  = static fn (string $part, string $value): string => Registry::elementFactory()->make($name . $part)->canonical($value);
        $date   = $clean(':DATE', $values['date']);

        if ($date !== '' && !(new Date($date))->isOK()) {
            throw new HttpBadRequestException(I18N::translate('This date is not valid.'));
        }

        if (self::hasTitle($name)) {
            $title = $clean(':TYPE', $values['title']);

            if ($title === '') {
                throw new HttpBadRequestException(I18N::translate('Give the event a name.'));
            }

            $gedcom = self::withLine($gedcom, 'TYPE', $title);
        }

        if (self::hasValue($name)) {
            $gedcom = self::withValue($gedcom, $clean('', $values['value']));
        }

        if (array_key_exists('kind', $values)) {
            if (!array_key_exists($values['kind'], WarPresenter::kinds()) || !array_key_exists($values['cert'], WarPresenter::certainties()) || !in_array($name, self::MILITARY, true)) {
                throw new HttpBadRequestException();
            }

            $gedcom = self::withLine($gedcom, 'TYPE', $values['kind']);
            $gedcom = self::withLine($gedcom, 'AGNC', $clean(':AGNC', $values['unit']));
            $gedcom = self::withLine($gedcom, '_CERT', $values['cert']);
        }

        $gedcom = self::withLine($gedcom, 'DATE', $date);
        $gedcom = self::withLine($gedcom, 'PLAC', $clean(':PLAC', $values['place']));
        $gedcom = self::withLine($gedcom, 'NOTE', Registry::elementFactory()->make('INDI:NOTE')->canonical($values['note']));

        // "Y" says that it happened, when nothing else is known.
        if (preg_match('/^1 (\w+)( Y)?$/', $gedcom, $match) === 1) {
            if (!in_array($match[1], self::ALWAYS, true)) {
                throw new HttpBadRequestException(I18N::translate('Write at least one thing about this event.'));
            }

            $gedcom = '1 ' . $match[1] . ' Y';
        } else {
            $gedcom = (string) preg_replace('/^(1 (?:' . implode('|', self::ALWAYS) . ')) Y(?=\n)/', '$1', $gedcom);
        }

        $this->save($record, $fact, $gedcom);
    }

    public function delete(string $xref, string $id): void
    {
        $record = $this->record($xref);
        $record->deleteFact($this->fact($record, $id)->id(), true);
    }

    /**
     * Whether the text of a note belongs to this person only. A shared note is another record.
     */
    public static function isOwnNote(Fact $fact): bool
    {
        return $fact->tag() === 'INDI:NOTE' && preg_match('/^@[^@]+@$/', $fact->value()) !== 1;
    }

    /** Whether the event has a name of its own. */
    public static function hasTitle(string $tag): bool
    {
        return in_array($tag, ['INDI:EVEN', 'INDI:FACT', 'FAM:EVEN'], true);
    }

    public static function hasValue(string $tag): bool
    {
        return self::hasTitle($tag) || in_array($tag, ['INDI:EDUC', 'INDI:GRAD', 'INDI:OCCU', 'INDI:PROP', ...self::MILITARY], true);
    }

    /**
     * The first note written inside an event.
     */
    public static function note(Fact $fact): string
    {
        return preg_match('/\n2 NOTE (?!@[^@\n]+@)(.*(?:\n3 CONT.*)*)/', $fact->gedcom(), $match) === 1 ? (string) preg_replace('/\n3 CONT ?/', "\n", $match[1]) : '';
    }

    /**
     * Replaces the text of the first line, and keeps the rest.
     */
    private static function withValue(string $gedcom, string $value): string
    {
        [$tag, $rest] = preg_match('/^(1 \w+).*(?:\n2 CONT.*)*((?:\n.*)*)$/', $gedcom, $match) === 1 ? [$match[1], $match[2]] : [$gedcom, ''];

        return $tag . ($value === '' ? '' : ' ' . str_replace("\n", "\n2 CONT ", $value)) . $rest;
    }

    /**
     * Replaces one detail of an event, or adds or removes it. A detail that does not change keeps what is below it,
     * such as the coordinates of a place.
     */
    private static function withLine(string $gedcom, string $tag, string $value): string
    {
        $line    = $value === '' ? '' : "\n2 " . $tag . ' ' . str_replace("\n", "\n3 CONT ", $value);
        $pattern = '/\n2 ' . preg_quote($tag, '/') . ' (?!@[^@\n]+@)(.*(?:\n3 CONT.*)*)(?:\n[3-9] .*)*/';

        if (preg_match($pattern, $gedcom, $match) !== 1) {
            return $gedcom . $line;
        }

        if ((string) preg_replace('/\n3 CONT ?/', "\n", $match[1]) === $value) {
            return $gedcom;
        }

        [$before, $after] = preg_split($pattern, $gedcom, 2);

        return $before . $line . $after;
    }

    private function record(string $xref): Individual|Family
    {
        if ($xref === $this->person->xref()) {
            return $this->person;
        }

        $family = $this->person->spouseFamilies()->first(static fn (Family $family): bool => $family->xref() === $xref);

        return Auth::checkFamilyAccess($family, true);
    }

    private function fact(Individual|Family $record, string $id): Fact
    {
        $fact = $record->facts([], false, null, true)->first(static fn (Fact $fact): bool => $fact->id() === $id)
            ?? throw new HttpBadRequestException(I18N::translate('Somebody changed this in the meantime. Reload the page.'));

        if (!$fact->canEdit()) {
            throw new HttpAccessDeniedException();
        }

        return $fact;
    }

    private function save(Individual|Family $record, Fact|null $fact, string $gedcom): void
    {
        if ($fact === null) {
            $record->createFact($gedcom, true);
        } elseif ($gedcom !== $fact->gedcom()) {
            $record->updateFact($fact->id(), $gedcom, true);
        }
    }
}
