namespace CoachLangues.Api.Data;

public static class SeedData
{
    public static readonly Scenario[] Scenarios =
    [
        new() { Id = 1, Slug = "restaurant", MinLevel = CefrLevel.A1,
            Title = "Commander au restaurant",
            Description = "Tu es au restaurant : demande la carte, commande un plat et règle l'addition.",
            AiRole = "You are a friendly waiter in a busy restaurant. Greet the customer, offer the menu, take their order, suggest a dessert, and bring the bill." },
        new() { Id = 2, Slug = "hotel", MinLevel = CefrLevel.A1,
            Title = "Arrivée à l'hôtel",
            Description = "Tu arrives à l'hôtel : présente ta réservation et pose des questions sur le séjour.",
            AiRole = "You are a hotel receptionist. Check the guest in, ask for their reservation name and ID, explain breakfast times and the Wi-Fi." },
        new() { Id = 3, Slug = "directions", MinLevel = CefrLevel.A2,
            Title = "Demander son chemin",
            Description = "Tu es perdu en ville : demande comment aller à la gare.",
            AiRole = "You are a local passer-by in the city centre. A tourist asks you for directions to the train station; give clear step-by-step directions and mention landmarks." },
        new() { Id = 4, Slug = "doctor", MinLevel = CefrLevel.A2,
            Title = "Chez le médecin",
            Description = "Explique tes symptômes au médecin et comprends ses conseils.",
            AiRole = "You are a general practitioner. Ask the patient about their symptoms, how long they have had them, and give simple advice. Never give real medical diagnoses beyond the role-play." },
        new() { Id = 5, Slug = "job-interview", MinLevel = CefrLevel.B1,
            Title = "Entretien d'embauche",
            Description = "Passe un entretien pour un poste qui t'intéresse.",
            AiRole = "You are a hiring manager interviewing a candidate. Ask about their background, strengths, a challenge they overcame, and why they want the job. Be professional and encouraging." },
        new() { Id = 6, Slug = "bank", MinLevel = CefrLevel.B1,
            Title = "Ouvrir un compte bancaire",
            Description = "Tu veux ouvrir un compte : renseigne-toi sur les documents et les frais.",
            AiRole = "You are a bank advisor. Help the customer open an account: explain required documents, account types and fees, and answer questions." },
        new() { Id = 7, Slug = "small-talk", MinLevel = CefrLevel.A2,
            Title = "Discussion entre collègues",
            Description = "Une conversation détendue à la machine à café.",
            AiRole = "You are a friendly new colleague chatting at the coffee machine. Talk about the weekend, hobbies and work, and ask follow-up questions." },
        new() { Id = 8, Slug = "complaint", MinLevel = CefrLevel.B2,
            Title = "Faire une réclamation",
            Description = "Ton colis est arrivé abîmé : obtiens un remboursement auprès du service client.",
            AiRole = "You are a customer service agent for an online shop. The customer received a damaged parcel. Be polite but follow procedure: ask for the order number and details before offering a solution." },
    ];
}
