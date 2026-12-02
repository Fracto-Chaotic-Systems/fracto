# Sending asset files to EC2

Update root, asset, admin and UI repositories from `main` together, then recreate
the containers to load the new persistent-storage setting and endpoints. On
EC2, the normal `npm run deploy:ec2:update` performs the matching main release.
No file transfer happens automatically during deployment or SQL import.

On the source server open Admin → Servers → This server → Asset file
synchronization, choose EC2, preview, review replacement/space counts, then send.
The associated SQL table groups must be imported separately. Send instruments
with Instrument export and generated terrain meshes with Mesh synchronization.

Both servers use the existing `FRACTO_DATABASE_SYNC_PEERS` endpoint/token pairs.
Administrator authorization applies; the existing explicitly enabled anonymous
lab sync policy also covers only the new browser preview/job actions. Peer
endpoints always require the dedicated peer token. Update both ends before use.

The existing Compose models bind mount stores the asset library and its private
transfer cache/backups. `FRACTO_ASSET_FILE_TRANSFER_PERSISTENT` defaults to true
in Compose; custom catalog directories need their own persistent mounts. Do not
erase staging/backups while jobs are active. Transfer does not approve assets
for public release or publish saved components into game releases.

Source folders, adjacent textures, media, metadata and originals move together.
This copies the whole registered library; it does not infer a subset from an SQL
bundle. Destination-only catalog entries block publication for a manual merge.
Shared IDs use the source metadata and files, with replaced-file backups.
External URLs, hidden/unregistered files and rendered image/video caches are
excluded. Full protocol, limits and recovery details are in the asset service's
`environment/FILE_TRANSFER.md`.

Run `npm run test:asset-files` from root for the package/publication, authenticated
HTTP and browser control checks. Existing instrument transfer regression tests
remain `npm run test:instrument-transfer`.
