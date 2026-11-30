import { MigrationInterface, QueryRunner } from 'typeorm';

// staff_db — our addition (phase 10): a copy of the user's profile photo
// (auth users.avatar_file_id, a file-service id), kept in sync from
// user.updated, so the staff directory can show photos without asking auth.
export class AddStaffAvatar1795600000000 implements MigrationInterface {
  name = 'AddStaffAvatar1795600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE staff_members ADD COLUMN avatar_file_id uuid`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE staff_members DROP COLUMN avatar_file_id`,
    );
  }
}
