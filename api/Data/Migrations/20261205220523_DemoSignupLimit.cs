using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace CoachLangues.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class DemoSignupLimit : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "DemoSignups",
                columns: table => new
                {
                    IpHash = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
                    Day = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    Count = table.Column<int>(type: "integer", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_DemoSignups", x => new { x.IpHash, x.Day });
                });

            migrationBuilder.CreateIndex(
                name: "IX_DemoSignups_Day",
                table: "DemoSignups",
                column: "Day");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "DemoSignups");
        }
    }
}
