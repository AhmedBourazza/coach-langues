using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace CoachLangues.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class AiUsageProvider : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<double>(
                name: "AudioSeconds",
                table: "AiUsages",
                type: "double precision",
                nullable: false,
                defaultValue: 0.0);

            migrationBuilder.AddColumn<int>(
                name: "Characters",
                table: "AiUsages",
                type: "integer",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.AddColumn<string>(
                name: "Provider",
                table: "AiUsages",
                type: "character varying(32)",
                maxLength: 32,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "Tier",
                table: "AiUsages",
                type: "character varying(8)",
                maxLength: 8,
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_AiUsages_Provider_CreatedAt",
                table: "AiUsages",
                columns: new[] { "Provider", "CreatedAt" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_AiUsages_Provider_CreatedAt",
                table: "AiUsages");

            migrationBuilder.DropColumn(
                name: "AudioSeconds",
                table: "AiUsages");

            migrationBuilder.DropColumn(
                name: "Characters",
                table: "AiUsages");

            migrationBuilder.DropColumn(
                name: "Provider",
                table: "AiUsages");

            migrationBuilder.DropColumn(
                name: "Tier",
                table: "AiUsages");
        }
    }
}
