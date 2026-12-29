<?php

declare(strict_types=1);

namespace Bonsai;

use Bonsai\Http\PersonPage;
use Bonsai\Http\StyleAction;
use Fisharebest\Webtrees\Auth;
use Fisharebest\Webtrees\Http\Middleware\AuthMember;
use Fisharebest\Webtrees\I18N;
use Fisharebest\Webtrees\Menu;
use Fisharebest\Webtrees\Module\AbstractModule;
use Fisharebest\Webtrees\Module\ModuleCustomInterface;
use Fisharebest\Webtrees\Module\ModuleCustomTrait;
use Fisharebest\Webtrees\Module\ModuleMenuInterface;
use Fisharebest\Webtrees\Module\ModuleMenuTrait;
use Fisharebest\Webtrees\Registry;
use Fisharebest\Webtrees\Tree;
use Fisharebest\Webtrees\View;

use function dirname;
use function is_file;
use function route;

/**
 * Entry point: registers the routes, the views, the translations and the menu.
 *
 * Accounts, roles, privacy rules and pending changes are always those of webtrees.
 */
final class BonsaiModule extends AbstractModule implements ModuleCustomInterface, ModuleMenuInterface
{
    use ModuleCustomTrait;
    use ModuleMenuTrait;

    public const string VERSION = '0.1.0';

    public function boot(): void
    {
        View::registerNamespace($this->name(), $this->resourcesFolder() . 'views/');

        $members_only = ['middleware' => [AuthMember::class]];
        $routes       = Registry::routeFactory()->routeMap();

        $routes
            ->get(PersonPage::class, '/tree/{tree}/bonsai/person/{xref}', new PersonPage($this))
            ->extras($members_only);

        $routes
            ->post(StyleAction::class, '/tree/{tree}/bonsai/style', new StyleAction())
            ->extras($members_only);
    }

    public function title(): string
    {
        return 'Bonsai';
    }

    public function description(): string
    {
        return I18N::translate('A modern, photo-first interface for your family tree.');
    }

    public function resourcesFolder(): string
    {
        return dirname(__DIR__) . '/resources/';
    }

    public function customModuleAuthorName(): string
    {
        return 'Bonsai contributors';
    }

    public function customModuleVersion(): string
    {
        return self::VERSION;
    }

    public function customModuleSupportUrl(): string
    {
        return 'https://github.com/ndx1905-github/webtrees-bonsai';
    }

    /**
     * @return array<string,string>
     */
    public function customTranslations(string $language): array
    {
        $file = $this->resourcesFolder() . 'lang/' . explode('-', $language)[0] . '.php';

        return is_file($file) ? require $file : [];
    }

    public function defaultMenuOrder(): int
    {
        return 1;
    }

    /**
     * Opens Bonsai on the person linked to the user's account, or on the default person of the tree.
     */
    public function getMenu(Tree $tree): Menu|null
    {
        if (!Auth::isMember($tree)) {
            return null;
        }

        $person = $tree->significantIndividual(Auth::user());

        if (!$person->canShow()) {
            return null;
        }

        return new Menu($this->title(), PersonPage::url($person), 'menu-bonsai');
    }
}
