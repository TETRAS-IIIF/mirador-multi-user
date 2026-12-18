# Duplicate sharing rights

Until migration `UniqueSharingRights`, sharing the same project, media or manifest twice with the same group, or adding a user twice to a group, could leave two rights at once, for example reader and editor. The highest one won, so lowering a right could have no effect.

Now there is a single right for each pair:

- sharing again raises the right, and never lowers it;
- lowering it is done by changing the access in the share dialog.

## Rights found twice during the update

The migration keeps the **highest** right, the one that already applied: nobody gains or loses access. The lower ones move to `duplicate_link_group_project`, `duplicate_link_media_group`, `duplicate_link_manifest_group` and `duplicate_link_user_group`. A table is created only when there is something to move, and the backend log says how many rows went where.

Someone may have meant to lower one of those rights. To see them, open a database shell with `just mysql`, then:

```sql
SHOW TABLES LIKE 'duplicate_link%';

SELECT p.id, p.title AS project, g.title AS group_name, l.rights AS kept, d.rights AS set_aside
FROM duplicate_link_group_project d
JOIN link_group_project l ON l.project = d.project AND l.user_group = d.user_group
JOIN project p ON p.id = d.project
JOIN user_group g ON g.id = d.user_group;
```

Correct a right from the share dialog of the project. Once reviewed, the tables can be dropped:

```sql
DROP TABLE IF EXISTS duplicate_link_group_project, duplicate_link_media_group, duplicate_link_manifest_group, duplicate_link_user_group;
```

Reverting the migration puts the rows back, as long as the tables were not dropped.
