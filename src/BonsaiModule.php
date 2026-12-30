<?php

declare(strict_types=1);

namespace Bonsai;

use Bonsai\Http\DuplicatesAction;
use Bonsai\Http\DuplicatesPage;
use Bonsai\Http\MapAction;
use Bonsai\Http\MapData;
use Bonsai\Http\MapPage;
use Bonsai\Http\PersonAction;
use Bonsai\Http\PersonPage;
use Bonsai\Http\PersonPanel;
use Bonsai\Http\PhotoAction;
use Bonsai\Http\PhotoPage;
use Bonsai\Http\PhotosPage;
use Bonsai\Http\PhotoUpload;
use Bonsai\Http\PlaceSuggestions;
use Bonsai\Http\StyleAction;
use Bonsai\Http\TimelineData;
use Bonsai\Http\TimelinePage;
use Bonsai\Http\TreeData;
use Bonsai\Http\TreePage;
use Bonsai\Http\WarData;
use Bonsai\Http\WarPage;
use Fisharebest\Webtrees\Auth;
use Fisharebest\Webtrees\Elements\CertaintyAssessment;
use Fisharebest\Webtrees\Elements\CustomElement;
use Fisharebest\Webtrees\Elements\CustomFact;
use Fisharebest\Webtrees\Elements\DateValue;
use Fisharebest\Webtrees\Elements\PlaceName;
use Fisharebest\Webtrees\Elements\SubmitterText;
use Fisharebest\Webtrees\Elements\WhereWithinSource;
use Fisharebest\Webtrees\Elements\XrefSource;
use Fisharebest\Webtrees\Http\Middleware\AuthEditor;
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

    public const string VERSION = '0.9.1';

    public function boot(): void
    {
        View::registerNamespace($this->name(), $this->resourcesFolder() . 'views/');

        // Names of the extra tags in the classic pages of webtrees, see Photo.
        Registry::elementFactory()->registerTags([
            'OBJE:_BACK'      => new CustomElement(I18N::translate('Back of the photo')),
            'OBJE:_BACK:NOTE' => new SubmitterText(I18N::translate('Text on the back')),
            'OBJE:_DATE'      => new DateValue(I18N::translate('Date')),
            'OBJE:_FACE'      => new CustomElement(I18N::translate('Face to name')),
            'OBJE:_DIFFERENT' => new CustomElement(I18N::translate('Similar, but another photo')),
            'OBJE:_VERSION'   => new CustomElement(I18N::translate('Other version of the photo')),
            'OBJE:_PLACE'     => new PlaceName(I18N::translate('Place')),
            'INDI:OBJE:_FACE' => new CustomElement(I18N::translate('Position of the face')),
            // Steps of a war journey, see WarPresenter.
            'INDI:_MILT'           => new CustomFact(I18N::translate('Military service'), [
                'TYPE'  => '0:1',
                'DATE'  => '0:1',
                'PLAC'  => '0:1',
                'AGNC'  => '0:1',
                '_CERT' => '0:1',
                'NOTE'  => '0:M',
                'OBJE'  => '0:M',
                'SOUR'  => '0:M',
                'RESN'  => '0:1',
            ]),
            'INDI:_MILT:TYPE'      => new Choice(I18N::translate('Kind of step'), WarPresenter::kinds()),
            'INDI:_MILT:DATE'      => new DateValue(I18N::translate('Date')),
            'INDI:_MILT:PLAC'      => new PlaceName(I18N::translate('Place')),
            'INDI:_MILT:AGNC'      => new CustomElement(I18N::translate('Military unit')),
            'INDI:_MILT:_CERT'     => new Choice(I18N::translate('How sure is it?'), WarPresenter::certainties()),
            'INDI:_MILT:SOUR'      => new XrefSource(I18N::translate('Source')),
            'INDI:_MILT:SOUR:PAGE' => new WhereWithinSource(I18N::translate('Citation details')),
            'INDI:_MILT:SOUR:QUAY' => new CertaintyAssessment(I18N::translate('Quality of data')),
        ]);

        $members_only = ['middleware' => [AuthMember::class]];
        $routes       = Registry::routeFactory()->routeMap();

        $routes
            ->get(TreePage::class, '/tree/{tree}/bonsai', new TreePage($this))
            ->extras($members_only);

        $routes
            ->get(TreeData::class, '/tree/{tree}/bonsai/data', new TreeData($this))
            ->extras($members_only);

        $routes
            ->get(PersonPanel::class, '/tree/{tree}/bonsai/panel/{xref}', new PersonPanel($this))
            ->extras($members_only);

        $routes
            ->get(PersonPage::class, '/tree/{tree}/bonsai/person/{xref}', new PersonPage($this))
            ->extras($members_only);

        $routes
            ->get(PhotosPage::class, '/tree/{tree}/bonsai/photos', new PhotosPage($this))
            ->extras($members_only);

        $routes
            ->get(PhotoPage::class, '/tree/{tree}/bonsai/photo/{xref}', new PhotoPage($this))
            ->extras($members_only);

        $routes
            ->get(TimelinePage::class, '/tree/{tree}/bonsai/timeline', new TimelinePage($this))
            ->extras($members_only);

        $routes
            ->get(TimelineData::class, '/tree/{tree}/bonsai/timeline/data', new TimelineData($this))
            ->extras($members_only);

        $routes
            ->get(WarPage::class, '/tree/{tree}/bonsai/war', new WarPage($this))
            ->extras($members_only);

        $routes
            ->get(WarData::class, '/tree/{tree}/bonsai/war/data', new WarData($this))
            ->extras($members_only);

        $routes
            ->get(MapPage::class, '/tree/{tree}/bonsai/map', new MapPage($this))
            ->extras($members_only);

        $routes
            ->get(MapData::class, '/tree/{tree}/bonsai/map/data', new MapData($this))
            ->extras($members_only);

        // The handlers check each record; this only turns away the users who can edit nothing.
        $editors_only = ['middleware' => [AuthEditor::class]];

        $routes
            ->post(MapAction::class, '/tree/{tree}/bonsai/map', new MapAction($this))
            ->extras($editors_only);

        $routes
            ->get(PlaceSuggestions::class, '/tree/{tree}/bonsai/places', new PlaceSuggestions($this))
            ->extras($editors_only);

        $routes
            ->get(DuplicatesPage::class, '/tree/{tree}/bonsai/duplicates', new DuplicatesPage($this))
            ->extras($editors_only);

        $routes
            ->post(DuplicatesAction::class, '/tree/{tree}/bonsai/duplicates', new DuplicatesAction($this))
            ->extras($editors_only);

        $routes
            ->post(PhotoUpload::class, '/tree/{tree}/bonsai/photos', new PhotoUpload($this))
            ->extras($editors_only);

        $routes
            ->post(PersonAction::class, '/tree/{tree}/bonsai/person/{xref}', new PersonAction($this))
            ->extras($editors_only);

        $routes
            ->post(PhotoAction::class, '/tree/{tree}/bonsai/photo/{xref}', new PhotoAction($this))
            ->extras($editors_only);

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

    public function getMenu(Tree $tree): Menu|null
    {
        if (!Auth::isMember($tree)) {
            return null;
        }

        return new Menu($this->title(), route(TreePage::class, ['tree' => $tree->name()]), 'menu-bonsai');
    }
}
