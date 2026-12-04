using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace CoachLangues.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class CallStats : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "CallStats",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    UserId = table.Column<Guid>(type: "uuid", nullable: false),
                    Language = table.Column<string>(type: "character varying(8)", maxLength: 8, nullable: false),
                    Seconds = table.Column<int>(type: "integer", nullable: false),
                    SpeakingSeconds = table.Column<int>(type: "integer", nullable: false),
                    WordsPerMinute = table.Column<int>(type: "integer", nullable: true),
                    WordsPerTurn = table.Column<int>(type: "integer", nullable: true),
                    Fillers = table.Column<int>(type: "integer", nullable: false),
                    TalkShare = table.Column<int>(type: "integer", nullable: true),
                    Mistakes = table.Column<int>(type: "integer", nullable: false),
                    CreatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_CallStats", x => x.Id);
                    table.ForeignKey(
                        name: "FK_CallStats_Users_UserId",
                        column: x => x.UserId,
                        principalTable: "Users",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_CallStats_UserId_CreatedAt",
                table: "CallStats",
                columns: new[] { "UserId", "CreatedAt" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "CallStats");
        }
    }
}
