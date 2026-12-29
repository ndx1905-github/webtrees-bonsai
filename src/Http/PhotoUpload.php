<?php

declare(strict_types=1);

namespace Bonsai\Http;

use Bonsai\BonsaiModule;
use Bonsai\Photo;
use Bonsai\PhotoEditor;
use Bonsai\PhotoLibrary;
use Fig\Http\Message\StatusCodeInterface;
use Fisharebest\Webtrees\Auth;
use Fisharebest\Webtrees\Http\Exceptions\HttpAccessDeniedException;
use Fisharebest\Webtrees\I18N;
use Fisharebest\Webtrees\MediaFile;
use Fisharebest\Webtrees\Module\ModuleMenuInterface;
use Fisharebest\Webtrees\Registry;
use Fisharebest\Webtrees\Tree;
use Fisharebest\Webtrees\Validator;
use League\Flysystem\FilesystemException;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Message\UploadedFileInterface;
use Psr\Http\Server\RequestHandlerInterface;

use function getimagesizefromstring;
use function response;
use function strlen;

use const IMAGETYPE_GIF;
use const IMAGETYPE_JPEG;
use const IMAGETYPE_PNG;
use const IMAGETYPE_WEBP;
use const UPLOAD_ERR_FORM_SIZE;
use const UPLOAD_ERR_INI_SIZE;
use const UPLOAD_ERR_OK;

/**
 * Receives one image: a new photo, the back of a photo that already exists, or a better version of it.
 */
final class PhotoUpload implements RequestHandlerInterface
{
    private const array EXTENSIONS = [
        IMAGETYPE_GIF  => 'gif',
        IMAGETYPE_JPEG => 'jpg',
        IMAGETYPE_PNG  => 'png',
        IMAGETYPE_WEBP => 'webp',
    ];

    public function __construct(private readonly BonsaiModule $module)
    {
    }

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $tree  = Validator::attributes($request)->tree();
        $user  = Validator::attributes($request)->user();
        $front = Validator::parsedBody($request)->string('front', '');
        $old   = Validator::parsedBody($request)->string('replaces', '');
        $xref  = Validator::parsedBody($request)->string('person', '');
        $file  = $request->getUploadedFiles()['file'] ?? null;

        Auth::checkComponentAccess($this->module, ModuleMenuInterface::class, $tree, $user);

        if (!Auth::canUploadMedia($tree, $user)) {
            throw new HttpAccessDeniedException();
        }

        if ($xref !== '') {
            Auth::checkIndividualAccess(Registry::individualFactory()->make($xref, $tree), true);
        }

        $error = $file instanceof UploadedFileInterface ? $file->getError() : -1;

        if ($error === UPLOAD_ERR_INI_SIZE || $error === UPLOAD_ERR_FORM_SIZE) {
            return $this->refuse(I18N::translate('This file is too large for the server.'));
        }

        if ($error !== UPLOAD_ERR_OK) {
            return $this->refuse(I18N::translate('The file did not arrive. Try again.'));
        }

        $contents  = (string) $file->getStream();
        $image     = @getimagesizefromstring($contents);
        $extension = $image === false ? null : self::EXTENSIONS[$image[2]] ?? null;

        if ($extension === null) {
            return $this->refuse(I18N::translate('Only JPEG, PNG, GIF and WebP images can be imported.'));
        }

        $editor = Registry::container()->get(PhotoEditor::class);
        $name   = (string) $file->getClientFilename();

        if ($old !== '') {
            $media = Auth::checkMediaAccess(Registry::mediaFactory()->make($old, $tree), true);
            $editor->addVersion($media, $name, $extension, $contents, Validator::parsedBody($request)->isInArray([0, 90, 180, 270])->integer('turn', 0));
        } elseif ($front !== '') {
            $media = Auth::checkMediaAccess(Registry::mediaFactory()->make($front, $tree), true);

            if ((new Photo($media))->fact(Photo::BACK) !== null) {
                return $this->refuse(I18N::translate('This photo already has a back.'));
            }

            $editor->addBack($media, $name, $extension, $contents);
        } else {
            $same = $this->identical($tree, $contents);

            if ($same !== null) {
                $xref !== '' && $editor->addPerson($same->media, $xref, null);

                return response(['duplicate' => true, 'xref' => $same->media->xref(), 'url' => PhotoPage::url($same->media)]);
            }

            $media = $editor->add($tree, $name, $extension, $contents);
        }

        $xref !== '' && $editor->addPerson($media, $xref, null);

        return response(['xref' => $media->xref(), 'url' => PhotoPage::url($media)]);
    }

    /**
     * A visible photo with exactly the same contents.
     */
    private function identical(Tree $tree, string $contents): Photo|null
    {
        $disk = $tree->mediaFilesystem();
        $size = strlen($contents);

        return (new PhotoLibrary($tree))->photos()->first(static function (Photo $photo) use ($disk, $size, $contents): bool {
            $file = $photo->front();

            if (!$file instanceof MediaFile || $file->isExternal()) {
                return false;
            }

            try {
                return $disk->fileSize($file->filename()) === $size && $disk->read($file->filename()) === $contents;
            } catch (FilesystemException) {
                return false;
            }
        });
    }

    private function refuse(string $message): ResponseInterface
    {
        return response(['error' => $message], StatusCodeInterface::STATUS_UNPROCESSABLE_ENTITY);
    }
}
