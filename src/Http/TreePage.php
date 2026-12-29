<?php

declare(strict_types=1);

namespace Bonsai\Http;

use Bonsai\BonsaiModule;
use Bonsai\Style;
use Fisharebest\Webtrees\Auth;
use Fisharebest\Webtrees\Http\ViewResponseTrait;
use Fisharebest\Webtrees\Module\ModuleMenuInterface;
use Fisharebest\Webtrees\Validator;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;

/**
 * The interactive family tree. The people are loaded separately, see TreeData.
 */
final class TreePage implements RequestHandlerInterface
{
    use ViewResponseTrait;

    public function __construct(private readonly BonsaiModule $module)
    {
    }

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $tree = Validator::attributes($request)->tree();
        $user = Validator::attributes($request)->user();
        $xref = Validator::queryParams($request)->isXref()->string('person', '');

        Auth::checkComponentAccess($this->module, ModuleMenuInterface::class, $tree, $user);

        // The requested person, or the person linked to the account, or the default person of the tree.
        $person = $tree->significantIndividual($user, $xref);

        $this->layout = $this->module->name() . '::layout';

        return $this->viewResponse($this->module->name() . '::tree', [
            'focus'  => $person->canShowName() ? $person->xref() : '',
            'module' => $this->module,
            'style'  => Style::fromPreference($user->getPreference(Style::USER_PREFERENCE)),
            'title'  => $tree->title(),
            'tree'   => $tree,
        ]);
    }
}
