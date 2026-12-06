using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace CoachLangues.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class AiUsageCacheTokens : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<int>(
                name: "CacheReadTokens",
                table: "AiUsages",
                type: "integer",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.AddColumn<int>(
                name: "CacheWriteTokens",
                table: "AiUsages",
                type: "integer",
                nullable: false,
                defaultValue: 0);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "CacheReadTokens",
                table: "AiUsages");

            migrationBuilder.DropColumn(
                name: "CacheWriteTokens",
                table: "AiUsages");
        }
    }
}
