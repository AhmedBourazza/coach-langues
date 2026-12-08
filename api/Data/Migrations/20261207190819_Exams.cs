using System;
using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql.EntityFrameworkCore.PostgreSQL.Metadata;

#nullable disable

namespace CoachLangues.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class Exams : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "ExamAttempts",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    UserId = table.Column<Guid>(type: "uuid", nullable: false),
                    Exam = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: false),
                    Kind = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: false),
                    Ref = table.Column<string>(type: "character varying(48)", maxLength: 48, nullable: true),
                    EntriesJson = table.Column<string>(type: "text", nullable: false),
                    Feedback = table.Column<bool>(type: "boolean", nullable: false),
                    Timed = table.Column<bool>(type: "boolean", nullable: false),
                    Phase = table.Column<string>(type: "character varying(12)", maxLength: 12, nullable: false),
                    ReadingSeconds = table.Column<int>(type: "integer", nullable: true),
                    ReadingDeadline = table.Column<DateTime>(type: "timestamp with time zone", nullable: true),
                    StartedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    SubmittedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: true),
                    Correct = table.Column<int>(type: "integer", nullable: true),
                    Total = table.Column<int>(type: "integer", nullable: true),
                    ListeningScore = table.Column<int>(type: "integer", nullable: true),
                    ReadingScore = table.Column<int>(type: "integer", nullable: true),
                    ResultJson = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_ExamAttempts", x => x.Id);
                    table.ForeignKey(
                        name: "FK_ExamAttempts_Users_UserId",
                        column: x => x.UserId,
                        principalTable: "Users",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "ExamAudioClips",
                columns: table => new
                {
                    Key = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
                    ContentType = table.Column<string>(type: "character varying(24)", maxLength: 24, nullable: false),
                    Data = table.Column<byte[]>(type: "bytea", nullable: false),
                    CreatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_ExamAudioClips", x => x.Key);
                });

            migrationBuilder.CreateTable(
                name: "ExamGeneratedItems",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    Exam = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: false),
                    Part = table.Column<int>(type: "integer", nullable: false),
                    Difficulty = table.Column<int>(type: "integer", nullable: false),
                    Fingerprint = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: false),
                    Json = table.Column<string>(type: "text", nullable: false),
                    Status = table.Column<string>(type: "character varying(12)", maxLength: 12, nullable: false),
                    Report = table.Column<string>(type: "text", nullable: true),
                    Answers = table.Column<int>(type: "integer", nullable: false),
                    Correct = table.Column<int>(type: "integer", nullable: false),
                    CreatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_ExamGeneratedItems", x => x.Id);
                });

            migrationBuilder.CreateTable(
                name: "ExamMasteries",
                columns: table => new
                {
                    UserId = table.Column<Guid>(type: "uuid", nullable: false),
                    Exam = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: false),
                    Key = table.Column<string>(type: "character varying(32)", maxLength: 32, nullable: false),
                    Theta = table.Column<double>(type: "double precision", nullable: false),
                    Answers = table.Column<int>(type: "integer", nullable: false),
                    Correct = table.Column<int>(type: "integer", nullable: false),
                    NextDrillAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: true),
                    UpdatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_ExamMasteries", x => new { x.UserId, x.Exam, x.Key });
                    table.ForeignKey(
                        name: "FK_ExamMasteries_Users_UserId",
                        column: x => x.UserId,
                        principalTable: "Users",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "ExamProfiles",
                columns: table => new
                {
                    UserId = table.Column<Guid>(type: "uuid", nullable: false),
                    Exam = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: false),
                    TargetScore = table.Column<int>(type: "integer", nullable: true),
                    ExamDate = table.Column<DateOnly>(type: "date", nullable: true),
                    MinutesPerDay = table.Column<int>(type: "integer", nullable: false),
                    CreatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    UpdatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_ExamProfiles", x => new { x.UserId, x.Exam });
                    table.CheckConstraint("CK_ExamProfiles_Minutes", "\"MinutesPerDay\" BETWEEN 5 AND 240");
                    table.CheckConstraint("CK_ExamProfiles_Target", "\"TargetScore\" IS NULL OR \"TargetScore\" BETWEEN 10 AND 990");
                    table.ForeignKey(
                        name: "FK_ExamProfiles_Users_UserId",
                        column: x => x.UserId,
                        principalTable: "Users",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "ExamReviews",
                columns: table => new
                {
                    UserId = table.Column<Guid>(type: "uuid", nullable: false),
                    Exam = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: false),
                    ItemId = table.Column<string>(type: "character varying(48)", maxLength: 48, nullable: false),
                    Question = table.Column<int>(type: "integer", nullable: false),
                    Box = table.Column<int>(type: "integer", nullable: false),
                    NextReviewAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    Lapses = table.Column<int>(type: "integer", nullable: false),
                    AddedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_ExamReviews", x => new { x.UserId, x.Exam, x.ItemId, x.Question });
                    table.CheckConstraint("CK_ExamReviews_Box", "\"Box\" BETWEEN 1 AND 5");
                    table.ForeignKey(
                        name: "FK_ExamReviews_Users_UserId",
                        column: x => x.UserId,
                        principalTable: "Users",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "ExamAnswers",
                columns: table => new
                {
                    Id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    AttemptId = table.Column<Guid>(type: "uuid", nullable: false),
                    UserId = table.Column<Guid>(type: "uuid", nullable: false),
                    Exam = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: false),
                    ItemId = table.Column<string>(type: "character varying(48)", maxLength: 48, nullable: false),
                    Question = table.Column<int>(type: "integer", nullable: false),
                    Part = table.Column<int>(type: "integer", nullable: false),
                    Skill = table.Column<string>(type: "character varying(24)", maxLength: 24, nullable: false),
                    Difficulty = table.Column<int>(type: "integer", nullable: false),
                    Choice = table.Column<int>(type: "integer", nullable: true),
                    Correct = table.Column<bool>(type: "boolean", nullable: false),
                    Flagged = table.Column<bool>(type: "boolean", nullable: false),
                    Seconds = table.Column<int>(type: "integer", nullable: false),
                    AnsweredAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_ExamAnswers", x => x.Id);
                    table.CheckConstraint("CK_ExamAnswers_Seconds", "\"Seconds\" BETWEEN 0 AND 3600");
                    table.ForeignKey(
                        name: "FK_ExamAnswers_ExamAttempts_AttemptId",
                        column: x => x.AttemptId,
                        principalTable: "ExamAttempts",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_ExamAnswers_AttemptId_ItemId_Question",
                table: "ExamAnswers",
                columns: new[] { "AttemptId", "ItemId", "Question" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_ExamAnswers_UserId_Exam_AnsweredAt",
                table: "ExamAnswers",
                columns: new[] { "UserId", "Exam", "AnsweredAt" });

            migrationBuilder.CreateIndex(
                name: "IX_ExamAttempts_UserId_Exam_StartedAt",
                table: "ExamAttempts",
                columns: new[] { "UserId", "Exam", "StartedAt" });

            migrationBuilder.CreateIndex(
                name: "IX_ExamGeneratedItems_Exam_Fingerprint",
                table: "ExamGeneratedItems",
                columns: new[] { "Exam", "Fingerprint" });

            migrationBuilder.CreateIndex(
                name: "IX_ExamGeneratedItems_Exam_Part_Status",
                table: "ExamGeneratedItems",
                columns: new[] { "Exam", "Part", "Status" });

            migrationBuilder.CreateIndex(
                name: "IX_ExamReviews_UserId_Exam_NextReviewAt",
                table: "ExamReviews",
                columns: new[] { "UserId", "Exam", "NextReviewAt" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "ExamAnswers");

            migrationBuilder.DropTable(
                name: "ExamAudioClips");

            migrationBuilder.DropTable(
                name: "ExamGeneratedItems");

            migrationBuilder.DropTable(
                name: "ExamMasteries");

            migrationBuilder.DropTable(
                name: "ExamProfiles");

            migrationBuilder.DropTable(
                name: "ExamReviews");

            migrationBuilder.DropTable(
                name: "ExamAttempts");
        }
    }
}
