using System;
using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql.EntityFrameworkCore.PostgreSQL.Metadata;

#nullable disable

#pragma warning disable CA1814 // Prefer jagged arrays over multidimensional

namespace CoachLangues.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class LearningPath : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<int>(
                name: "UnitId",
                table: "Sessions",
                type: "integer",
                nullable: true);

            migrationBuilder.AddColumn<bool>(
                name: "Listed",
                table: "Scenarios",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.CreateTable(
                name: "UnitContents",
                columns: table => new
                {
                    Id = table.Column<int>(type: "integer", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    UnitId = table.Column<int>(type: "integer", nullable: false),
                    TargetLanguage = table.Column<string>(type: "character varying(8)", maxLength: 8, nullable: false),
                    NativeLanguage = table.Column<string>(type: "character varying(8)", maxLength: 8, nullable: false),
                    Json = table.Column<string>(type: "text", nullable: false),
                    CreatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_UnitContents", x => x.Id);
                });

            migrationBuilder.CreateTable(
                name: "UnitProgress",
                columns: table => new
                {
                    UserId = table.Column<Guid>(type: "uuid", nullable: false),
                    UnitId = table.Column<int>(type: "integer", nullable: false),
                    TargetLanguage = table.Column<string>(type: "character varying(8)", maxLength: 8, nullable: false),
                    LessonDone = table.Column<bool>(type: "boolean", nullable: false),
                    PracticeBest = table.Column<int>(type: "integer", nullable: true),
                    SceneDone = table.Column<bool>(type: "boolean", nullable: false),
                    QuizBest = table.Column<int>(type: "integer", nullable: true),
                    CompletedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: true),
                    UpdatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_UnitProgress", x => new { x.UserId, x.TargetLanguage, x.UnitId });
                    table.ForeignKey(
                        name: "FK_UnitProgress_Users_UserId",
                        column: x => x.UserId,
                        principalTable: "Users",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.UpdateData(
                table: "Scenarios",
                keyColumn: "Id",
                keyValue: 1,
                column: "Listed",
                value: true);

            migrationBuilder.UpdateData(
                table: "Scenarios",
                keyColumn: "Id",
                keyValue: 2,
                column: "Listed",
                value: true);

            migrationBuilder.UpdateData(
                table: "Scenarios",
                keyColumn: "Id",
                keyValue: 3,
                column: "Listed",
                value: true);

            migrationBuilder.UpdateData(
                table: "Scenarios",
                keyColumn: "Id",
                keyValue: 4,
                column: "Listed",
                value: true);

            migrationBuilder.UpdateData(
                table: "Scenarios",
                keyColumn: "Id",
                keyValue: 5,
                column: "Listed",
                value: true);

            migrationBuilder.UpdateData(
                table: "Scenarios",
                keyColumn: "Id",
                keyValue: 6,
                column: "Listed",
                value: true);

            migrationBuilder.UpdateData(
                table: "Scenarios",
                keyColumn: "Id",
                keyValue: 7,
                column: "Listed",
                value: true);

            migrationBuilder.UpdateData(
                table: "Scenarios",
                keyColumn: "Id",
                keyValue: 8,
                column: "Listed",
                value: true);

            migrationBuilder.InsertData(
                table: "Scenarios",
                columns: new[] { "Id", "AiRole", "Description", "Listed", "MinLevel", "Slug", "Title" },
                values: new object[,]
                {
                    { 9, "You are a friendly new neighbour meeting the learner in the hallway of the building. Introduce yourself, ask simple personal questions (name, country, job, family) and share a little about yourself.", "Tu rencontres ton nouveau voisin : présente-toi et fais connaissance.", false, "A1", "neighbour", "Rencontre avec un voisin" },
                    { 10, "You are a shopkeeper in a small grocery shop. Help the customer find products, tell them prices clearly with numbers, and take payment.", "Tu fais des courses dans un petit magasin : demande des produits et leur prix.", false, "A1", "shop", "Au petit magasin" },
                    { 11, "You are a ticket clerk at a train station. Help the traveller choose a train, give times, prices, platform numbers, and explain single versus return tickets.", "Tu achètes un billet de train au guichet.", false, "A2", "train-station", "À la gare" },
                    { 12, "You are the learner's friend on the phone. You are happy to go out but you are busy on some days, so negotiate a day, a time and an activity together.", "Tu organises une sortie avec un ami : propose une activité, un jour et une heure.", false, "A2", "plans", "Organiser une sortie" }
                });

            migrationBuilder.CreateIndex(
                name: "IX_UnitContents_UnitId_TargetLanguage_NativeLanguage",
                table: "UnitContents",
                columns: new[] { "UnitId", "TargetLanguage", "NativeLanguage" },
                unique: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "UnitContents");

            migrationBuilder.DropTable(
                name: "UnitProgress");

            migrationBuilder.DeleteData(
                table: "Scenarios",
                keyColumn: "Id",
                keyValue: 9);

            migrationBuilder.DeleteData(
                table: "Scenarios",
                keyColumn: "Id",
                keyValue: 10);

            migrationBuilder.DeleteData(
                table: "Scenarios",
                keyColumn: "Id",
                keyValue: 11);

            migrationBuilder.DeleteData(
                table: "Scenarios",
                keyColumn: "Id",
                keyValue: 12);

            migrationBuilder.DropColumn(
                name: "UnitId",
                table: "Sessions");

            migrationBuilder.DropColumn(
                name: "Listed",
                table: "Scenarios");
        }
    }
}
