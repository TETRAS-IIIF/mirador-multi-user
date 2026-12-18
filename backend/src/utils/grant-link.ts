import { ObjectLiteral, Repository } from 'typeorm';

/** Lowest first: the position gives the rank in the SQL below. */
const RANKS = `'reader', 'editor', 'admin'`;

/**
 * Gives a group (or a user, for group members) a right on an item. The pair
 * has a single row: granting again raises the right when the new one is
 * higher, and never lowers it. Sharing as reader with someone who is already
 * admin leaves them admin; lowering goes through the "change access" routes,
 * which check the caller's rights against the current one.
 *
 * One statement, so two people sharing at the same time can't create two rows.
 *
 * @param relations the two relations of the link entity that form the pair
 */
export async function grantLink<Link extends ObjectLiteral>(
  repository: Repository<Link>,
  link: Link,
  relations: [string, string],
) {
  const { metadata } = repository;
  const columns = relations.map(
    (name) =>
      metadata.findRelationWithPropertyPath(name).joinColumns[0].databaseName,
  );
  const raw = await repository.query(
    `INSERT INTO \`${metadata.tableName}\` (\`rights\`, \`${columns[0]}\`, \`${columns[1]}\`)
     VALUES (?, ?, ?)
     ON DUPLICATE KEY UPDATE
       \`id\` = LAST_INSERT_ID(\`id\`),
       \`rights\` = IF(FIELD(VALUES(\`rights\`), ${RANKS}) > FIELD(\`rights\`, ${RANKS}), VALUES(\`rights\`), \`rights\`)`,
    [link.rights, ...relations.map((name) => link[name].id)],
  );
  // Same shape as TypeORM's InsertResult, which some routes return.
  const ids = [{ id: raw.insertId }];
  return { identifiers: ids, generatedMaps: ids, raw };
}
