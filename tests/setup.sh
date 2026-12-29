#!/usr/bin/env bash
# Creates a disposable webtrees site with an invented family and Bonsai installed.
# Usage: tests/setup.sh DIRECTORY [WEBTREES_VERSION] [PORT]
set -euo pipefail

target=$1
version=${2:-2.2.8}
port=${3:-8088}
module=$(cd "$(dirname "$0")/.." && pwd)
site=$target/webtrees
password=${BONSAI_TEST_PASSWORD:-$(head -c 18 /dev/urandom | base64 | tr -dc 'a-zA-Z0-9')}

mkdir -p "$target"
[ -f "$target/webtrees-$version.zip" ] || curl -fsSL -o "$target/webtrees-$version.zip" \
    "https://github.com/fisharebest/webtrees/releases/download/$version/webtrees-$version.zip"
rm -rf "$site"
unzip -q "$target/webtrees-$version.zip" -d "$target"
ln -s "$module" "$site/modules_v4/bonsai"

cd "$site"
touch data/test.sqlite
php index.php config-ini --dbtype=sqlite --dbname=test --base-url="http://127.0.0.1:$port" >/dev/null

# The first web request creates the database tables.
php -S "127.0.0.1:$port" -t "$site" >/dev/null 2>&1 &
server=$!
trap 'kill $server' EXIT
for _ in $(seq 40); do curl -s -o /dev/null "http://127.0.0.1:$port/" && break; sleep 0.25; done

php index.php tree demo --create --title="Applegate family" >/dev/null
php index.php tree-import demo "$module/tests/fixtures/demo.ged" >/dev/null
php index.php tree-setting demo PEDIGREE_ROOT_ID I1 >/dev/null

for role in none access edit accept admin; do
    php index.php user "$role" --create --real-name="Test $role" --email="$role@example.org" --password="$password" >/dev/null
    php index.php user-setting "$role" verified 1 >/dev/null
    php index.php user-setting "$role" verified_by_admin 1 >/dev/null
    php index.php user-tree-setting "$role" demo canedit "$role" >/dev/null
done

php index.php user-setting admin auto_accept 1 >/dev/null

# An administrator of the site, not only of the tree.
php index.php user owner --create --real-name="Test owner" --email="owner@example.org" --password="$password" >/dev/null
for setting in verified verified_by_admin canadmin auto_accept; do
    php index.php user-setting owner "$setting" 1 >/dev/null
done

mkdir -p data/media
php -r '
foreach (["nora" => [0x9d, 0x7a, 0x55], "DSC_0001" => [0x70, 0x80, 0x60], "wedding" => [0x5b, 0x6f, 0x8a]] as $name => [$r, $g, $b]) {
    $image = imagecreatetruecolor(900, 700);
    imagefill($image, 0, 0, imagecolorallocate($image, $r, $g, $b));
    imagefilledellipse($image, 450, 330, 260, 330, imagecolorallocate($image, 235, 214, 188));
    imagejpeg($image, "data/media/$name.jpg");
}'
echo "$password" > "$target/password"
echo "Site ready in $site"
