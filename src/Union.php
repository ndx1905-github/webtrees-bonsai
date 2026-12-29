<?php

declare(strict_types=1);

namespace Bonsai;

use Fisharebest\Webtrees\Fact;
use Fisharebest\Webtrees\Family;
use Fisharebest\Webtrees\I18N;
use Fisharebest\Webtrees\Individual;

use function array_filter;
use function implode;
use function min;

/**
 * A marriage or another union: when it began, when and how it ended.
 */
final class Union
{
    public const string DEATH   = 'death';
    public const string DIVORCE = 'divorce';

    public function __construct(public readonly Family $family)
    {
    }

    /**
     * Year of the wedding, or 0.
     */
    public function start(): int
    {
        return $this->family->getMarriageDate()->isOK() ? $this->family->getMarriageDate()->gregorianYear() : 0;
    }

    /**
     * Year of the divorce or of the first death, or 0.
     */
    public function end(): int
    {
        $divorce = $this->divorce();

        if ($divorce !== null) {
            return $divorce->date()->isOK() ? $divorce->date()->gregorianYear() : 0;
        }

        $deaths = $this->deaths();

        return $deaths === [] ? 0 : min($deaths);
    }

    /**
     * How the union ended: one of the constants, or an empty text.
     */
    public function how(): string
    {
        return $this->divorce() !== null ? self::DIVORCE : ($this->deaths() === [] ? '' : self::DEATH);
    }

    /**
     * Whether webtrees knows a wedding, even without a date.
     */
    public function married(): bool
    {
        return $this->divorce() !== null || $this->family->facts(['MARR'], false, null, true)->isNotEmpty();
    }

    /**
     * One line of text, such as "married in 1921, until the death of Ada in 1937".
     */
    public function text(): string
    {
        $end = $this->end();

        return implode(', ', array_filter([
            $this->start() !== 0 ? I18N::translate('married in %s', (string) $this->start()) : ($this->married() && $this->divorce() === null ? I18N::translate('married') : ''),
            match ($this->how()) {
                self::DIVORCE => $end !== 0 ? I18N::translate('divorced in %s', (string) $end) : I18N::translate('divorced'),
                self::DEATH   => I18N::translate('until a death in %s', (string) $end),
                default       => '',
            },
        ]));
    }

    private function divorce(): Fact|null
    {
        return $this->family->facts(['DIV'], false, null, true)->first();
    }

    /**
     * @return array<int,int>
     */
    private function deaths(): array
    {
        return $this->family->spouses()
            ->filter(static fn (Individual $person): bool => $person->canShow() && $person->getDeathDate()->isOK())
            ->map(static fn (Individual $person): int => $person->getDeathDate()->gregorianYear())
            ->values()
            ->all();
    }
}
