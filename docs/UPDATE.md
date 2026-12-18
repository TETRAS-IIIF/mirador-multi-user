# Updating a production instance

From the `mirador-multi-user` folder, with the stack running:

```bash
just update_prod
```

It asks for confirmation twice: before updating, and before restarting the services. Steps:

1. Fetch `main` and stop there if there is nothing new.
2. Save the database in `dumps/before-update_<date>.sql.gz`. If this fails, nothing is changed. The uploaded files are not copied, because an update doesn't change them: the regular [backup](BACKUP.md) covers them.
3. `git pull`, then build the images. The previous version keeps running meanwhile, and stays if the build fails.
4. Replace the services and wait until each one is healthy. The app is down for the time they take to start. The database keeps running unless its own definition changed, for example a new MariaDB version.
5. Check that the database schema matches the code.

Everything is logged in `deploy-history.md`. Then check the instance with `just smoke`.

## Going back to the previous version

The recipe prints the exact commands at the end, whether the update worked or not:

```bash
git checkout <previous commit>
docker compose stop backend
just mysql_restore dumps/before-update_<date>.sql.gz
just up --build -d
```

Restoring replaces the whole database with the dump: **what users saved since the update is lost**. If no migration ran, skip the `stop` and `mysql_restore` lines.

`git checkout` leaves the server on a fixed commit. Run `git switch main` before the next update.

The dumps stay in `dumps/`: delete the old ones from time to time.
