<?php

declare(strict_types=1);

namespace Bonsai;

use Fisharebest\Webtrees\I18N;

/**
 * How well a fact is documented, from its GEDCOM sources (SOUR) and their quality (QUAY).
 */
enum Reliability: string
{
    case Documented = 'documented';
    case ToConfirm = 'to-confirm';
    case NoSource = 'no-source';

    /**
     * @param array<int,int|null> $qualities One value per source: 0 to 3, or null when it is not specified.
     */
    public static function fromQualities(array $qualities): self
    {
        if ($qualities === []) {
            return self::NoSource;
        }

        foreach ($qualities as $quality) {
            if ($quality === null || $quality >= 2) {
                return self::Documented;
            }
        }

        return self::ToConfirm;
    }

    public function label(): string
    {
        return match ($this) {
            self::Documented => I18N::translate('Documented'),
            self::ToConfirm  => I18N::translate('To be confirmed'),
            self::NoSource   => I18N::translate('No source'),
        };
    }
}
