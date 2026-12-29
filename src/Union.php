<?php

declare(strict_types=1);

namespace Bonsai;

use Fisharebest\Webtrees\Fact;
use Fisharebest\Webtrees\Family;
use Fisharebest\Webtrees\I18N;

use function array_filter;
use function array_key_exists;
use function implode;
use function min;

use const PHP_INT_MAX;

/**
 * A marriage or another union: when it began, when and how it ended.
 */
final class Union
{
    public const string BEFORE  = 'before';
    public const string DEATH   = 'death';
    public const string DIVORCE = 'divorce';

    /** @var array<string,int>|null */
    private array|null $remarriages = null;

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
     * Year of the divorce or of the first death, or 0. When only a later marriage shows that the union was over,
     * the year of that marriage.
     */
    public function end(): int
    {
        $divorce = $this->divorce();

        if ($divorce !== null) {
            return $divorce->date()->isOK() ? $divorce->date()->gregorianYear() : 0;
        }

        return min($this->deaths() ?: array_filter($this->remarriages()) ?: [0]);
    }

    /**
     * How the union ended: one of the constants, or an empty text.
     */
    public function how(): string
    {
        return match (true) {
            $this->divorce() !== null   => self::DIVORCE,
            $this->deaths() !== []      => self::DEATH,
            $this->remarriages() !== [] => self::BEFORE,
            default                     => '',
        };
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
                self::BEFORE  => $end !== 0 ? I18N::translate('ended before %s, by divorce or death', (string) $end) : I18N::translate('ended before the next marriage, by divorce or death'),
                default       => '',
            },
        ]));
    }

    private function divorce(): Fact|null
    {
        return $this->family->facts(['DIV'], false, null, true)->first();
    }

    /**
     * Years of the deaths that can have ended the union. Somebody who married again was alive after it, and a
     * partner who died after that marriage was no longer married.
     *
     * @return array<int,int>
     */
    private function deaths(): array
    {
        $deaths      = [];
        $remarriages = $this->remarriages();
        $limit       = min(array_filter($remarriages) ?: [PHP_INT_MAX]);

        foreach ($this->family->spouses() as $person) {
            if (!array_key_exists($person->xref(), $remarriages) && $person->canShow() && $person->getDeathDate()->isOK()) {
                $year = $person->getDeathDate()->gregorianYear();

                if ($year <= $limit) {
                    $deaths[] = $year;
                }
            }
        }

        return $deaths;
    }

    /**
     * The partners who married somebody else after this union, with the year of that marriage, or 0.
     *
     * @return array<string,int>
     */
    private function remarriages(): array
    {
        if ($this->remarriages === null) {
            $this->remarriages = [];

            foreach ($this->family->spouses() as $person) {
                $next = (new PersonPresenter($person))->unions()
                    ->pluck('union')
                    ->skipUntil(fn (Union $union): bool => $union->family === $this->family)
                    ->skip(1)
                    ->first(static fn (Union $union): bool => $union->married());

                if ($next !== null) {
                    $this->remarriages[$person->xref()] = $next->start();
                }
            }
        }

        return $this->remarriages;
    }
}
