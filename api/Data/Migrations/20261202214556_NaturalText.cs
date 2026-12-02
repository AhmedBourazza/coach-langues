using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace CoachLangues.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class NaturalText : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "NaturalText",
                table: "Messages",
                type: "character varying(1000)",
                maxLength: 1000,
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "NaturalText",
                table: "Messages");
        }
    }
}
