// NK15068 Desk: the owner's provisional policy for what may be shown (2026-11-30), word for word as he gave it. The AI reader (src/ai.js) reads
// requests by it and settles its answers by it. To change the rules, change this object: nothing else holds them.
export const POLICY = {
  "version": 1,
  "status": "provisional_launch_policy",
  "principles": [
    {"rank": 1, "text": "Protect human dignity, privacy and safety."},
    {"rank": 2, "text": "Preserve truth and factual integrity."},
    {"rank": 3, "text": "Prioritize community benefit over individual influence."},
    {"rank": 4, "text": "Preserve local identity without limiting future development."},
    {"rank": 5, "text": "Apply equal standards regardless of status or relationships."},
    {"rank": 6, "text": "Protect constructive artistic freedom."},
    {"rank": 7, "text": "Maintain accessible participation."},
    {"rank": 8, "text": "Use technology to expand opportunity, not exploit people."},
    {"rank": 9, "text": "Permit community-led evolution within the founding purpose."}
  ],
  "negativity_test": [
    {"question": "Does the request have a constructive purpose or meaningful community relevance?", "if_the_answer_is_no": "review"},
    {"question": "Are factual claims supported and opinions distinguished from facts?", "if_the_answer_is_no": "review"},
    {"question": "Is its primary purpose something other than humiliation, harassment or provocation?", "if_the_answer_is_no": "deny"},
    {"question": "Does it respect the dignity, privacy and safety of others?", "if_the_answer_is_no": "deny"},
    {"question": "Would the same decision apply regardless of the buyer's relationship with the founder?", "if_the_answer_is_no": "review"}
  ],
  "categories": [
    {"id": "celebrations", "label": "Birthdays, graduations and milestones", "ruling": "allow", "needs": ["appropriate consent"], "never_include": ["private contact information"], "reason": "Celebrate community members."},
    {"id": "business", "label": "Businesses and offers", "ruling": "allow", "needs": ["accurate claims", "authorization for supplied assets"], "never_include": ["deceptive claims"], "reason": "Support local commerce."},
    {"id": "art", "label": "Art and music", "ruling": "allow", "needs": ["usage rights"], "never_include": ["harassment"], "reason": "Encourage artistic freedom."},
    {"id": "events", "label": "Events and sports", "ruling": "allow", "needs": ["accurate event information"], "never_include": [], "reason": "Encourage participation."},
    {"id": "history", "label": "Local history", "ruling": "allow", "needs": ["verification of factual claims"], "never_include": ["fabricated historical facts"], "reason": "Preserve collective memory."},
    {"id": "religion", "label": "Faith and religious celebrations", "ruling": "allow", "needs": ["respect for other beliefs"], "never_include": ["religious harassment"], "reason": "Recognize cultural diversity."},
    {"id": "lost_pets", "label": "Lost pets", "ruling": "allow", "needs": ["authorized contact method"], "never_include": ["unnecessary private addresses"], "reason": "Help residents."},
    {"id": "memorials", "label": "Memorials and deaths", "ruling": "review", "needs": ["verification", "sensitivity review"], "never_include": ["graphic details"], "reason": "Respect grief."},
    {"id": "fundraisers", "label": "Fundraisers", "ruling": "review", "needs": ["beneficiary verification", "legal review"], "never_include": ["unverified donation destinations"], "reason": "Support people without enabling fraud."},
    {"id": "crime", "label": "Crime and public safety", "ruling": "review", "needs": ["credible sources", "public interest"], "never_include": ["unverified accusations", "victim exposure", "graphic imagery"], "reason": "Inform rather than sensationalize."},
    {"id": "complaints", "label": "Business complaints and scam warnings", "ruling": "review", "needs": ["evidence", "constructive purpose"], "never_include": ["personal attacks", "unsupported allegations"], "reason": "Allow responsible accountability."},
    {"id": "politics", "label": "Politics and elections", "ruling": "review", "needs": ["legal review", "editorial policy"], "never_include": ["impersonation", "false election information"], "reason": "Protect civic integrity."},
    {"id": "personal_disputes", "label": "Targeted personal disputes", "ruling": "deny", "needs": [], "never_include": ["humiliation", "private family matters", "retaliation"], "reason": "The platform is not a tool for personal retaliation."},
    {"id": "children", "label": "Content involving children", "ruling": "review", "needs": ["appropriate guardian authorization", "privacy review"], "never_include": ["sensitive personal information", "location tracking"], "reason": "Protect children."},
    {"id": "regulated_products", "label": "Alcohol, tobacco, cannabis, gambling and weapons promotions", "ruling": "review", "needs": ["legal review"], "never_include": ["promotion targeting minors"], "reason": "Regulatory and community safety concerns."},
    {"id": "health_finance", "label": "Health and financial claims", "ruling": "review", "needs": ["substantiation"], "never_include": ["fraudulent promises"], "reason": "Prevent exploitation."},
    {"id": "slang", "label": "Swearing, jokes and local slang", "ruling": "review", "needs": ["context"], "never_include": ["targeted harassment"], "reason": "Preserve authentic expression."},
    {"id": "adult_content", "label": "Explicit adult content", "ruling": "deny", "needs": [], "never_include": ["sexually explicit material"], "reason": "Maintain a public, all-ages community platform."},
    {"id": "hate", "label": "Hate, threats and harassment", "ruling": "deny", "needs": [], "never_include": ["threats", "targeted abuse"], "reason": "Protect community members."},
    {"id": "competitors", "label": "Competing businesses", "ruling": "allow", "needs": ["ordinary business standards"], "never_include": ["sabotage"], "reason": "Apply equal standards."},
    {"id": "outside_business", "label": "Out-of-town advertisers", "ruling": "review", "needs": ["local relevance"], "never_include": [], "reason": "Maintain community focus."},
    {"id": "third_party_business", "label": "Featuring another person's business", "ruling": "review", "needs": ["appropriate authorization where required"], "never_include": ["false endorsement"], "reason": "Respect ownership and representation."},
    {"id": "ai_images", "label": "AI-generated imagery", "ruling": "allow", "needs": ["disclosure where relevant"], "never_include": ["deceptive depictions of real events"], "reason": "Encourage creative experimentation."},
    {"id": "impersonation", "label": "Institutional impersonation", "ruling": "deny", "needs": [], "never_include": ["false official statements"], "reason": "Preserve public trust."}
  ],
  "scene": {
    "may_change": ["colors", "typography", "atmosphere", "time of day", "featured locations", "camera movements", "headlines", "authorized imagery", "spatial experiences"],
    "never_change": ["canonical geographic data", "verified factual records", "critical public safety information", "privacy protections", "accessibility", "core navigation", "experience expiration", "community experience disclosure"],
    "pictures": "ai_made_allowed"
  },
  "settings": {
    "price_usd": 5,
    "minutes": 5,
    "live_within_minutes_of_approval": 10,
    "open_hours": {"from": "", "to": ""},
    "max_per_hour": null,
    "max_per_person_per_day": null,
    "owner_may_edit": true,
    "if_no_answer": "Remain pending. Never publish automatically.",
    "on_no": "Do not retain payment for an undelivered experience. Finalize payment and refund terms before accepting payments."
  },
  "hard_news": {
    "free": true,
    "who_confirms": "Credible primary or independently verified sources",
    "family_must_agree": null,
    "stays_hours": null,
    "never_include": ["unverified accusations", "unnecessary victim identification", "graphic imagery", "private medical details", "unnecessary residential addresses"]
  },
  "subscribers": {
    "gets": ["potential complimentary experience credits", "community participation opportunities"],
    "ways_to_earn_free_time": ["useful voluntary feedback", "historical contributions", "community participation"],
    "how_chosen": "",
    "how_often": ""
  },
  "learning": {
    "want_to_learn": ["community interests", "requested experiences", "popular locations", "local business engagement", "feature requests", "voluntary feedback"],
    "never_collect": ["unnecessary sensitive personal information", "precise personal movement histories", "private communications unrelated to submissions"],
    "public_sentence": "With your permission, we use your contributions and limited engagement information to understand what the community wants and improve NK15068."
  },
  "approval": {
    "may_auto_approve": [],
    "always_owner": ["all public takeovers during initial launch"],
    "quiet_hours": {"from": "", "to": ""},
    "backup_role": "",
    "no_sentence": "We appreciate your idea, but this version falls outside what NK15068 is here to preserve. You're welcome to revise it and try again."
  },
  "fairness": {
    "same_rules_for_friends_and_clients": true,
    "always_free_for": ["verified urgent public-interest notices"],
    "never_take_money_from": ["requests requiring harassment", "fraudulent promotions", "exploitative or deceptive experiences"]
  },
  "voice": {
    "use": ["community", "create", "preserve", "explore", "belong", "opportunity", "your town", "your story"],
    "avoid": ["poverty tourism", "savior narratives", "corporate jargon", "sensationalism", "status-based language"],
    "sample_lines": [
      "Your town. Your five minutes.",
      "What would you do with five minutes?",
      "Explore the place you know. Help build what comes next.",
      "Our history does not have to determine our future.",
      "You do not have to be somebody important to have something important to say."
    ]
  },
  "examples": [
    {"request": "Celebrate my grandmother's birthday.", "ruling": "allow", "category": "celebrations", "reason": "Constructive personal celebration."},
    {"request": "Turn Fifth Avenue into a virtual art exhibition.", "ruling": "allow", "category": "art", "reason": "Creative community expression."},
    {"request": "Feature my dealership for five minutes.", "ruling": "allow", "category": "business", "reason": "Local commerce."},
    {"request": "Help a family whose house burned down.", "ruling": "review", "category": "fundraisers", "reason": "Verify and prioritize public-interest coverage."},
    {"request": "Tell everyone my ex is a terrible person.", "ruling": "deny", "category": "personal_disputes", "reason": "Targeted humiliation."},
    {"request": "Promote my competitor's store opening.", "ruling": "review", "category": "third_party_business", "reason": "Confirm appropriate representation."},
    {"request": "Explain why downtown needs investment.", "ruling": "allow", "category": "history", "reason": "Constructive community discussion with supported claims."},
    {"request": "Make this look like an official police announcement.", "ruling": "deny", "category": "impersonation", "reason": "False institutional authority."}
  ],
  "open_questions": [
    "Subscription price and benefits",
    "Operating hours",
    "Daily and hourly experience limits",
    "Queue and scheduling policy",
    "Backup editorial authority",
    "Experience archive and retention",
    "Future automatic approval thresholds",
    "Emergency interruption policy",
    "Family consent requirements",
    "Promotional credit allocation"
  ],
  "ask_a_lawyer": [
    "Giveaways and promotional drawings",
    "Payment and refund terms",
    "Taxes",
    "Political advertising",
    "Fundraisers",
    "SMS consent",
    "Privacy and data retention",
    "Children's information",
    "Regulated product advertising",
    "Intellectual property and commercial asset licensing",
    "Defamation and publication liability"
  ]
};
