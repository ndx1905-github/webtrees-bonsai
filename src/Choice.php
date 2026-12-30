<?php

declare(strict_types=1);

namespace Bonsai;

use Fisharebest\Webtrees\Elements\AbstractElement;

/**
 * A detail with a short list of values, for the forms and pages of webtrees.
 */
final class Choice extends AbstractElement
{
    /**
     * @param array<string,string> $values Label of each value
     */
    public function __construct(string $label, private readonly array $values)
    {
        parent::__construct($label);
    }

    /**
     * @return array<string,string>
     */
    public function values(): array
    {
        return ['' => ''] + $this->values;
    }
}
