import { MigrationInterface, QueryRunner } from 'typeorm';

// User decision (2026-11-30): patient documents and lab reports up to
// 100 MB (avatars 5 MB — enforced per category by file-service). The table
// keeps a hard ceiling at the largest category limit.
export class RaiseFileSizeLimit1795700000000 implements MigrationInterface {
  name = 'RaiseFileSizeLimit1795700000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE files DROP CONSTRAINT chk_files_size;
      ALTER TABLE files ADD CONSTRAINT chk_files_size
        CHECK (size_bytes > 0 AND size_bytes <= 104857600);
    `);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE files DROP CONSTRAINT chk_files_size;
      ALTER TABLE files ADD CONSTRAINT chk_files_size
        CHECK (size_bytes > 0 AND size_bytes <= 20971520);
    `);
  }
}
