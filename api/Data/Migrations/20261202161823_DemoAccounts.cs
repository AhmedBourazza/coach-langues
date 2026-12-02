using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace CoachLangues.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class DemoAccounts : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<bool>(
                name: "IsDemo",
                table: "Users",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.CreateIndex(
                name: "IX_Users_IsDemo_CreatedAt",
                table: "Users",
                columns: new[] { "IsDemo", "CreatedAt" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_Users_IsDemo_CreatedAt",
                table: "Users");

            migrationBuilder.DropColumn(
                name: "IsDemo",
                table: "Users");
        }
    }
}
