<?php

declare(strict_types=1);

namespace Bonsai;

use Fisharebest\Webtrees\Family;
use Fisharebest\Webtrees\Individual;

use function strtolower;

/**
 * How a child belongs to a family. webtrees keeps it on the link of the child ("relationship to parents").
 */
enum ChildLink: string
{
    case Birth   = '';
    case Adopted = 'adopted';
    case Foster  = 'foster';

    public static function of(Individual $child, Family $family): self
    {
        foreach ($child->facts(['FAMC'], false, null, true) as $fact) {
            if ($fact->value() === '@' . $family->xref() . '@') {
                return self::tryFrom(strtolower($fact->attribute('PEDI'))) ?? self::Birth;
            }
        }

        return self::Birth;
    }
}
