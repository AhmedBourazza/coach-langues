using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace CoachLangues.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class RemoveLearningPath : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            // Retire le parcours guidé (abandonné) des bases où sa migration avait été appliquée.
            // Sans effet sur une base neuve : chaque instruction vérifie d'abord l'existence.
            migrationBuilder.Sql("""
                DROP TABLE IF EXISTS "UnitProgress";
                DROP TABLE IF EXISTS "UnitContents";
                DELETE FROM "Scenarios" WHERE "Id" IN (9, 10, 11, 12)
                    AND NOT EXISTS (SELECT 1 FROM "Sessions" WHERE "ScenarioId" IN (9, 10, 11, 12));
                DELETE FROM "Messages" WHERE "SessionId" IN (SELECT "Id" FROM "Sessions" WHERE "ScenarioId" IN (9, 10, 11, 12));
                DELETE FROM "Sessions" WHERE "ScenarioId" IN (9, 10, 11, 12);
                DELETE FROM "Scenarios" WHERE "Id" IN (9, 10, 11, 12);
                ALTER TABLE "Sessions" DROP COLUMN IF EXISTS "UnitId";
                ALTER TABLE "Scenarios" DROP COLUMN IF EXISTS "Listed";
                DELETE FROM "__EFMigrationsHistory" WHERE "MigrationId" LIKE '%_LearningPath';
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {

        }
    }
}
