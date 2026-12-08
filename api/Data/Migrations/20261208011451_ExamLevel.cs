using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace CoachLangues.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class ExamLevel : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<int>(
                name: "KnownScore",
                table: "ExamProfiles",
                type: "integer",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "Level",
                table: "ExamProfiles",
                type: "text",
                nullable: true);

            migrationBuilder.AddCheckConstraint(
                name: "CK_ExamProfiles_KnownScore",
                table: "ExamProfiles",
                sql: "\"KnownScore\" IS NULL OR \"KnownScore\" BETWEEN 10 AND 990");

            migrationBuilder.AddCheckConstraint(
                name: "CK_ExamProfiles_Level",
                table: "ExamProfiles",
                sql: "\"Level\" IS NULL OR \"Level\" IN ('A1', 'A2', 'B1', 'B2', 'C1')");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropCheckConstraint(
                name: "CK_ExamProfiles_KnownScore",
                table: "ExamProfiles");

            migrationBuilder.DropCheckConstraint(
                name: "CK_ExamProfiles_Level",
                table: "ExamProfiles");

            migrationBuilder.DropColumn(
                name: "KnownScore",
                table: "ExamProfiles");

            migrationBuilder.DropColumn(
                name: "Level",
                table: "ExamProfiles");
        }
    }
}
