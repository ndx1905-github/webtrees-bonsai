<?php

declare(strict_types=1);

namespace Bonsai;

use Fisharebest\Webtrees\I18N;

/**
 * The visual styles. A style only changes the appearance, never the features or the data.
 */
enum Style: string
{
    case Album = 'album';
    case Museum = 'museum';
    case Magazine = 'magazine';

    public const string USER_PREFERENCE = 'bonsai_style';

    public static function fromPreference(string $value): self
    {
        return self::tryFrom($value) ?? self::Album;
    }

    public function label(): string
    {
        return match ($this) {
            self::Album    => I18N::translate('Photo album'),
            self::Museum   => I18N::translate('Museum'),
            self::Magazine => I18N::translate('Magazine'),
        };
    }
}
