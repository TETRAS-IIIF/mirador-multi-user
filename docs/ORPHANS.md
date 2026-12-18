# Annotations of deleted projects

Until migration `AnnotationProjectForeignKeys`, deleting a project (or an account) left its annotations in the database, unreachable from the app. Now the database deletes them with the project: annotations, pages, batches and rejections.

## Rows left by earlier deletions

The migration can't keep those rows in place, and doesn't destroy them: it moves them to `orphan_annotation`, `orphan_annotation_page`, `orphan_annotation_rejection` and `orphan_annotation_batch`. A table is created only when there is something to move, and the backend log says how many rows went where.

The app never reads these tables. They can hold the annotations of people who deleted their account, so **look at them and drop them** once you know you don't need them.

Open a database shell with `just mysql`, then:

```sql
SHOW TABLES LIKE 'orphan%';
SELECT projectId, COUNT(*) FROM orphan_annotation GROUP BY projectId;
```

To drop them (make a backup first with `just backup`, this can't be undone):

```sql
DROP TABLE IF EXISTS orphan_annotation, orphan_annotation_page, orphan_annotation_rejection, orphan_annotation_batch;
```

Reverting the migration puts the rows back, as long as the tables were not dropped.

## Count them before updating

```sql
SELECT COUNT(*) FROM annotation WHERE projectId NOT IN (SELECT id FROM project);
```
