<?php

declare(strict_types=1);

namespace Bonsai\Http;

use Bonsai\BonsaiModule;
use Bonsai\Style;
use Fisharebest\Webtrees\Auth;
use Fisharebest\Webtrees\Http\ViewResponseTrait;
use Fisharebest\Webtrees\I18N;
use Fisharebest\Webtrees\Module\ModuleMenuInterface;
use Fisharebest\Webtrees\Validator;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;

/**
 * The lives of the family in time, with their photos and the history around them.
 */
final class TimelinePage implements RequestHandlerInterface
{
    use ViewResponseTrait;

    public function __construct(private readonly BonsaiModule $module)
    {
    }

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $tree = Validator::attributes($request)->tree();
        $user = Validator::attributes($request)->user();

        Auth::checkComponentAccess($this->module, ModuleMenuInterface::class, $tree, $user);

        $this->layout = $this->module->name() . '::layout';

        return $this->viewResponse($this->module->name() . '::timeline', [
            'module' => $this->module,
            'person' => Validator::queryParams($request)->isXref()->string('person', ''),
            'style'  => Style::fromPreference($user->getPreference(Style::USER_PREFERENCE)),
            'title'  => I18N::translate('Timeline'),
            'tree'   => $tree,
        ]);
    }
}
