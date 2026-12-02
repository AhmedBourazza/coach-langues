using CoachLangues.Api.Data;
using CoachLangues.Api.Tests.Infrastructure;
using Microsoft.EntityFrameworkCore;

namespace CoachLangues.Api.Tests;

public class DatabaseTests(PostgresFixture postgres) : ApiTestBase(postgres)
{
    [Fact]
    public async Task Les_migrations_sont_appliquees_et_correspondent_au_modele()
    {
        await Factory.WithDbAsync(async db =>
        {
            Assert.Empty(await db.Database.GetPendingMigrationsAsync());
            // Échoue si une entité a été modifiée sans créer de migration.
            Assert.False(db.Database.HasPendingModelChanges(), "Modèle modifié sans migration : lancer « dotnet ef migrations add ».");
            Assert.Equal(8, await db.Scenarios.CountAsync(s => s.Listed));       // scènes libres
            Assert.Equal(12, await db.Scenarios.CountAsync());                  // + scènes du parcours
        });
    }

    [Fact]
    public async Task Les_contraintes_protegent_les_donnees()
    {
        var user = await NewUserAsync();
        await user.StartSessionAsync();

        await Factory.WithDbAsync(async db =>
        {
            // Niveau de mémorisation hors bornes
            await Assert.ThrowsAnyAsync<Exception>(() =>
                db.Vocabulary.ExecuteUpdateAsync(s => s.SetProperty(v => v.Box, 9)));

            // Mot rattaché à un utilisateur inexistant
            db.Vocabulary.Add(new VocabularyItem { UserId = Guid.NewGuid(), Language = "en", Term = "orphan", Translation = "orphelin" });
            await Assert.ThrowsAnyAsync<DbUpdateException>(() => db.SaveChangesAsync());
            db.ChangeTracker.Clear();

            // Une scène jouée ne peut pas être supprimée
            await Assert.ThrowsAnyAsync<Exception>(() => db.Scenarios.Where(s => s.Id == 1).ExecuteDeleteAsync());
        });
    }

    [Fact]
    public async Task Supprimer_un_compte_supprime_ses_conversations_et_son_carnet()
    {
        var user = await NewUserAsync();
        var session = await user.StartSessionAsync();
        await user.SendAsync(session.Id, "Hello");
        var userId = user.Profile!.Id;

        await Factory.WithDbAsync(async db =>
        {
            await db.Users.Where(u => u.Id == userId).ExecuteDeleteAsync();

            Assert.False(await db.Sessions.AnyAsync(s => s.UserId == userId));
            Assert.False(await db.Messages.AnyAsync(m => m.SessionId == session.Id));
            Assert.False(await db.Vocabulary.AnyAsync(v => v.UserId == userId));
        });
    }
}
