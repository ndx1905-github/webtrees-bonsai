<?php

declare(strict_types=1);

namespace Bonsai\Http;

use Bonsai\BonsaiModule;
use Bonsai\PersonPresenter;
use Bonsai\Style;
use Fisharebest\Webtrees\Auth;
use Fisharebest\Webtrees\Http\ViewResponseTrait;
use Fisharebest\Webtrees\Individual;
use Fisharebest\Webtrees\Module\ModuleMenuInterface;
use Fisharebest\Webtrees\Registry;
use Fisharebest\Webtrees\Validator;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;

use function route;

/**
 * Everything the current user may see about one person.
 */
final class PersonPage implements RequestHandlerInterface
{
    use ViewResponseTrait;

    public function __construct(private readonly BonsaiModule $module)
    {
    }

    public static function url(Individual $person): string
    {
        return route(self::class, ['tree' => $person->tree()->name(), 'xref' => $person->xref()]);
    }

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $tree = Validator::attributes($request)->tree();
        $user = Validator::attributes($request)->user();
        $xref = Validator::attributes($request)->isXref()->string('xref');

        Auth::checkComponentAccess($this->module, ModuleMenuInterface::class, $tree, $user);

        $person = Auth::checkIndividualAccess(Registry::individualFactory()->make($xref, $tree));

        $this->layout = $this->module->name() . '::layout';

        return $this->viewResponse($this->module->name() . '::person', [
            'module' => $this->module,
            'page'   => new PersonPresenter($person),
            'style'  => Style::fromPreference($user->getPreference(Style::USER_PREFERENCE)),
            'title'  => $person->fullName(),
            'tree'   => $tree,
        ]);
    }
}
