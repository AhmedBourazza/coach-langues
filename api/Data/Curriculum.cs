namespace CoachLangues.Api.Data;

/// <summary>
/// Une unité du parcours : une situation de la vie réelle, un point de grammaire, une compétence visée,
/// une scène à jouer et ses missions. Valable pour toutes les langues apprises : le contenu (mots, leçon,
/// exercices) est généré une fois par langue apprise / langue maternelle, puis gardé en base.
/// </summary>
public sealed record UnitDefinition(
    int Id, CefrLevel Level, int Order, string Slug, int ScenarioId,
    string Theme, string Grammar, string CanDo, string[] Missions);

public static class Curriculum
{
    public static readonly UnitDefinition[] Units =
    [
        // ---------- A1 ----------
        new(101, CefrLevel.A1, 1, "hello", 9,
            "Greetings and introducing yourself: name, country, job, how are you",
            "The verb 'to be' in the present (I am, you are, he/she is) and subject pronouns",
            "I can greet someone and introduce myself",
            ["Say hello and your name", "Say where you are from", "Ask the other person a question about them"]),
        new(102, CefrLevel.A1, 2, "cafe", 1,
            "Ordering food and drinks at a café: menu items, please / thank you",
            "Polite requests: 'I would like…' / 'Can I have…?' + articles a/an",
            "I can order food and drinks politely",
            ["Order a drink", "Order something to eat", "Say please and thank you"]),
        new(103, CefrLevel.A1, 3, "shop", 10,
            "Shopping in a small shop: numbers, prices, quantities, colours",
            "Numbers and prices, 'How much is / are…?', singular and plural nouns",
            "I can ask for a price and buy something",
            ["Ask for a product", "Ask how much it costs", "Pay and say goodbye"]),
        new(104, CefrLevel.A1, 4, "hotel", 2,
            "Checking in at a hotel: reservation, name spelling, room, breakfast time",
            "Spelling with the alphabet and telling the time (at 7 o'clock)",
            "I can check in at a hotel",
            ["Say you have a reservation", "Spell your name", "Ask what time breakfast is"]),
        new(105, CefrLevel.A1, 5, "directions", 3,
            "Asking for directions in town: places, left, right, straight on",
            "Imperatives (turn left, go straight) and prepositions of place (next to, opposite)",
            "I can ask the way and understand simple directions",
            ["Ask where a place is", "Repeat the directions to check", "Thank the person"]),
        new(106, CefrLevel.A1, 6, "daily", 7,
            "Talking about your daily routine with a colleague: wake up, work, lunch, evening",
            "Present simple for habits and frequency words (always, often, never)",
            "I can describe my day",
            ["Say what time you get up", "Describe one habit with a frequency word", "Ask about their day"]),
        new(107, CefrLevel.A1, 7, "family", 9,
            "Talking about your family and friends with a neighbour",
            "Possessives (my, your, his, her) and 'have got' / 'has'",
            "I can talk about my family",
            ["Say who is in your family", "Describe one person", "Ask about their family"]),
        new(108, CefrLevel.A1, 8, "doctor", 4,
            "At the doctor: body parts, simple symptoms, how long",
            "'I have a…' for symptoms and 'since / for' with time",
            "I can explain a simple health problem",
            ["Say what hurts", "Say since when", "Ask what you should do"]),

        // ---------- A2 ----------
        new(201, CefrLevel.A2, 1, "restaurant", 1,
            "A full meal at a restaurant: booking, ordering three courses, asking for the bill",
            "Countable and uncountable nouns: some / any / a few / a little",
            "I can have a full meal at a restaurant and pay",
            ["Order a starter and a main course", "Ask a question about a dish", "Ask for the bill"]),
        new(202, CefrLevel.A2, 2, "weekend", 7,
            "Telling a colleague about your last weekend",
            "Past simple: regular and common irregular verbs (went, saw, ate, had)",
            "I can tell a short story in the past",
            ["Say where you went", "Say what you did (two verbs in the past)", "Ask about their weekend"]),
        new(203, CefrLevel.A2, 3, "train", 11,
            "Buying a train ticket: destination, times, single / return, platform",
            "Questions with what time / how long / which, and comparisons (cheaper, faster)",
            "I can buy a ticket and understand travel information",
            ["Ask for a ticket to a city", "Ask what time the train leaves", "Choose between two options"]),
        new(204, CefrLevel.A2, 4, "plans", 12,
            "Making plans with a friend: invitations, accepting, refusing, suggesting a time",
            "Future with 'going to' and the present continuous for plans; 'Shall we…? / Why don't we…?'",
            "I can invite someone and agree on a plan",
            ["Invite your friend", "Suggest a day and a time", "Agree on a final plan"]),
        new(205, CefrLevel.A2, 5, "hotel-problem", 2,
            "A problem at the hotel: noisy room, broken shower, asking for a change",
            "Polite complaints and requests: 'Could you…?', 'There is a problem with…'",
            "I can explain a problem politely and ask for a solution",
            ["Explain the problem", "Ask politely for a solution", "Accept or refuse the offer"]),
        new(206, CefrLevel.A2, 6, "returns", 8,
            "Returning a damaged product to customer service",
            "Present perfect for recent events (it has arrived damaged, I have tried)",
            "I can complain about a product and get a refund",
            ["Explain what is wrong", "Say what you have already tried", "Ask for a refund or exchange"]),
        new(207, CefrLevel.A2, 7, "bank", 6,
            "Opening a bank account: documents, card, online banking, fees",
            "Modal verbs: need to / have to / can / must",
            "I can deal with a simple administrative task",
            ["Say you want to open an account", "Ask which documents you need", "Ask about the fees"]),
        new(208, CefrLevel.A2, 8, "interview", 5,
            "A first job interview: experience, skills, availability",
            "Present perfect vs past simple for experience (I have worked… / I worked there in 2022)",
            "I can talk about my experience and skills",
            ["Present your experience", "Give one skill with an example", "Ask a question about the job"]),
    ];

    public static UnitDefinition? Find(int id) => Units.FirstOrDefault(u => u.Id == id);

    /// <summary>Scènes propres au parcours (absentes de la grille des scènes libres).</summary>
    public static readonly Scenario[] UnitScenarios =
    [
        new() { Id = 9, Slug = "neighbour", MinLevel = CefrLevel.A1, Listed = false,
            Title = "Rencontre avec un voisin",
            Description = "Tu rencontres ton nouveau voisin : présente-toi et fais connaissance.",
            AiRole = "You are a friendly new neighbour meeting the learner in the hallway of the building. Introduce yourself, ask simple personal questions (name, country, job, family) and share a little about yourself." },
        new() { Id = 10, Slug = "shop", MinLevel = CefrLevel.A1, Listed = false,
            Title = "Au petit magasin",
            Description = "Tu fais des courses dans un petit magasin : demande des produits et leur prix.",
            AiRole = "You are a shopkeeper in a small grocery shop. Help the customer find products, tell them prices clearly with numbers, and take payment." },
        new() { Id = 11, Slug = "train-station", MinLevel = CefrLevel.A2, Listed = false,
            Title = "À la gare",
            Description = "Tu achètes un billet de train au guichet.",
            AiRole = "You are a ticket clerk at a train station. Help the traveller choose a train, give times, prices, platform numbers, and explain single versus return tickets." },
        new() { Id = 12, Slug = "plans", MinLevel = CefrLevel.A2, Listed = false,
            Title = "Organiser une sortie",
            Description = "Tu organises une sortie avec un ami : propose une activité, un jour et une heure.",
            AiRole = "You are the learner's friend on the phone. You are happy to go out but you are busy on some days, so negotiate a day, a time and an activity together." },
    ];
}
