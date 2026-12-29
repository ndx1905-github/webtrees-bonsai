<?php

declare(strict_types=1);

namespace Bonsai\Http;

use Bonsai\BonsaiModule;
use Bonsai\PersonPresenter;
use Fisharebest\Webtrees\Auth;
use Fisharebest\Webtrees\Module\ModuleMenuInterface;
use Fisharebest\Webtrees\Registry;
use Fisharebest\Webtrees\Validator;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;

use function response;
use function view;

/**
 * Summary of one person, shown beside the tree.
 */
final class PersonPanel implements RequestHandlerInterface
{
    public function __construct(private readonly BonsaiModule $module)
    {
    }

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $tree = Validator::attributes($request)->tree();
        $xref = Validator::attributes($request)->isXref()->string('xref');

        Auth::checkComponentAccess($this->module, ModuleMenuInterface::class, $tree, Validator::attributes($request)->user());

        $person = Auth::checkIndividualAccess(Registry::individualFactory()->make($xref, $tree));

        return response(view($this->module->name() . '::panel', ['module' => $this->module, 'page' => new PersonPresenter($person)]))
            ->withHeader('cache-control', 'private, no-store');
    }
}
