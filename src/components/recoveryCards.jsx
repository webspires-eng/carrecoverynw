// Picks the text for the recovery cards. Plain functions with no React or
// database, so tests/templates.test.mjs can check them.
//
// Many stored cards read like a completed job in the page's town, and the owner
// has not confirmed those jobs. A stored description is shown only if it clearly
// describes a service and makes none of the claims below. If there is any doubt,
// a generic example is shown instead.
import { SHOW_RECOVERY_STORIES } from './unconfirmedContent.jsx';

// Stored cards are matched to these examples by icon_name.
export const RECOVERY_EXAMPLES = [
    {
        type: 'Flat Battery',
        title: 'Vehicle will not start',
        description: 'If the battery is flat, a jump start may help. If the vehicle still will not start, it may need recovery to a garage.',
        icon_name: 'Battery',
        color_theme: 'yellow',
    },
    {
        type: 'Low Clearance',
        title: 'Low or modified vehicle',
        description: 'Low vehicles may need a shallower loading angle to reduce the risk of scraping. Tell us about low bumpers or body kits when you call.',
        icon_name: 'Car',
        color_theme: 'blue',
    },
    {
        type: 'Motorway Breakdown',
        title: 'Motorway or main road',
        description: 'Get to a safe place if you can. If you are in danger or in a live lane, call 999 first. Then tell us the road, your direction of travel and the nearest marker or junction.',
        icon_name: 'Route',
        color_theme: 'orange',
    },
    {
        type: 'Locked Wheels',
        title: 'Wheels that will not turn',
        description: 'A vehicle with seized brakes or locked wheels may need different loading equipment. Tell us which wheels are stuck.',
        icon_name: 'Lock',
        color_theme: 'green',
    },
    {
        type: 'Accident Recovery',
        title: 'Vehicle damaged in a collision',
        description: 'Once everyone is safe, tell us what is damaged, whether the vehicle rolls and steers, and where you want it taken.',
        icon_name: 'TriangleAlert',
        color_theme: 'red',
    },
    {
        type: 'Transport',
        title: 'Planned vehicle transport',
        description: 'To move a vehicle between two addresses, tell us both addresses, the make and model, and whether it starts, rolls and steers.',
        icon_name: 'Truck',
        color_theme: 'purple',
    },
];

// A service description talks about "our" service or to "you".
const SERVICE_WORDING = /\b(?:our [^.!?]{0,60}\b(?:service|services|recovery|transport)\b|(?:you|your|you're)\b)/i;

// Starts like a story: "A hatchback ...", "Following a ...", "We completed ...".
const STORY_OPENING = /^\W*(?:(?:a|an|one|this|the|two|another|following|after|during|late|early|when)\b|(?:our (?:\w+ ){0,4}(?:team|drivers?|operators?|technicians?|trucks?)|we) \w+ed\b)/i;
const GENERAL_OPENING = /^\W*(?:an? (?:flat|dead|faulty|weak) battery|an? (?:breakdown|collision|accident|crash|low[- ]clearance (?:vehicle|car)|motorway breakdown)|after an? (?:accident|collision|crash)|locked wheels) (?:recovery )?(?:can|could|may|needs?|requires?|is|are|often|creates?|leaves?|,)/i;

// Anything that tells, labels or hints at a job, wherever it appears.
const STORY_WORDING = [
    /\b(?:was|were|had|did|became|began|broke|lost|left|took|found|felt|chose|gave|got|went|came|kept|made|sent|brought|drove|met|ran|stood)\b/i,
    /\b(?:representative|typical|example|scenario|case|story|recent|recently|today|yesterday|last (?:week|night|month))\b/i,
    /\b(?:completed|performed|handled|undertaken|attended|carried out|call-?outs?|jobs?)\b/i,
    /\b(?:regularly|routinely|frequently|often (?:recover|assist|attend|help|see|deal|respond|move|transport)|commonly (?:recover|assist|attend|help|see))\b/i,
    /\b(?:we|team|crew|drivers?|operators?|technicians?|specialists?|trucks?|flatbed|winch|it|customer|owner|motorist|car|van|vehicle|hatchback|saloon) (?:then |also |safely |quickly |carefully |securely |promptly |successfully |immediately )*(?!(?:need|seed|speed|feed|bed|shed|red)\b)(?!(?:based|equipped|trained|insured|used|designed|stranded|damaged|involved|affected|needed|required|loaded)\b)\w{2,}ed\b/i,
    // An outcome with no "is", "are" or "be" before it: "Recovered safely near ...".
    /(?<!\b(?:be|is|are|being)(?: [\w-]+,?){0,4} )\b(?:arranged|assisted|cleared|collected|delivered|dispatched|lifted|loaded|moved|provided|recovered|removed|repaired|resolved|restarted|secured|supplied|towed|transported|used)\b/i,
    /\b(?:customer|owner|motorist|driver) (?:needed|required|reported|called|contacted|requested)\b/i,
    /\b(?:near|on|at|from|outside|along|around|between) (?:the )?[A-Z][\w'’]+(?: [A-Z][\w'’]+)* (?:Road|Street|Lane|Avenue|Way|Drive|Close|Hill|Park|Station|Roundabout|Estate|Centre|Retail|Interchange)\b/,
];

/** True only if the text clearly describes a service, not a job. */
export function isServiceDescription(value) {
    if (typeof value !== 'string' || !value.trim()) return false;
    if (STORY_OPENING.test(value) && !GENERAL_OPENING.test(value)) return false;
    if (STORY_WORDING.some((pattern) => pattern.test(value))) return false;
    return SERVICE_WORDING.test(value);
}

// Promises nobody has confirmed. Cards that make one use the generic example.
const UNCONFIRMED_CLAIMS = [
    // Arrival times: "within 45 minutes", "arrives quickly". Not "24 hours a day".
    /\b(?!24\b)(?:\d+|an?|one|half an) ?-?(?:minutes?|mins?|hours?|hrs?)\b|\b(?:within|in|under) (?:minutes|seconds|the hour)\b/i,
    /\b(?:arriv|reach|get(?:s|ting)? to you)\w*\b[^.!?]{0,40}\b(?:quickly|fast|rapidly|promptly|immediately|instantly|swiftly)\b/i,
    /\b(?:fast|quick|rapid|swift|prompt|immediate) arrivals?\b/i,
    /\b(?:respond|dispatch|attend)\w*\b[^.!?]{0,40}\b(?:immediately|instantly)\b|\b(?:immediate|instant) (?:[\w-]+ ){0,3}(?:response|dispatch|attendance)\b/i,
    // Absolute guarantees. "Helps reduce the risk of damage" is fine.
    /\bdamage[- ]free\b|\b100 ?%|\bguarante\w+|\bevery time\b/i,
    /\b(?:without|no|zero) (?:[\w-]+ ){0,4}(?:damage|harm|scraping|scratching|scratches|risk)\b/i,
    /\b(?:we|our [^.!?]{0,40}?) (?:prevents?|avoids?|eliminates?)\b[^.!?]{0,60}\b(?:damage|scraping|scratching)\b/i,
    // Staff or trucks based locally, or local knowledge.
    /\blocal(?:ly)?[- ](?:based )?(?:[\w-]+ ){0,2}(?:teams?|operators?|drivers?|specialists?|experts?|crews?|trucks?|technicians?|units?|fleet|dispatch|response|knowledge)\b/i,
    /\b(?:based|stationed|positioned) (?:in|near|around|across|locally)\b|\b(?:nearest|closest|nearby) (?:[\w-]+ ){0,2}(?:teams?|operators?|drivers?|trucks?|technicians?|units?)\b|\b(?:our|a) (?:[\w-]+ )?(?:depot|yard|hub|base)\b/i,
];

/** True if the text, with its placeholders filled in, makes one of those promises. */
export function hasUnconfirmedClaim(value, location = '') {
    if (UNCONFIRMED_CLAIMS.some((pattern) => pattern.test(value))) return true;
    if (!location) return false;

    // "[town] team" or "team in [town]". "[town] drivers" can mean motorists.
    const town = location.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const staff = '(?:teams?|operators?|crews?|technicians?|engineers?|trucks?)';
    return new RegExp(`(?<!\\w)${town}(?:['’]s)? (?:(?:car|vehicle|recovery|breakdown|roadside|towing|emergency|rescue|support|assistance|tow) ){0,3}${staff}\\b`, 'i').test(value)
        || new RegExp(`\\b(?:${staff}|our drivers) (?:(?:are|is|based|working|available) )*(?:in|near|around|across|throughout) (?:and around |central )?${town}(?!\\w)`, 'i').test(value);
}

/**
 * Cards to show. Only a stored description is used: the stored titles, places
 * ("[town] City Centre", "[town] to London") and statuses ("Damage-Free") make
 * even a service description read like a finished job.
 */
export function getRecoveryCards(stored, { location = '', roads = '', showStories = SHOW_RECOVERY_STORIES } = {}) {
    const fill = (value) => (typeof value === 'string' ? value : '')
        // Some stored placeholders are mistyped, such as {location} or ((location)).
        .replace(/[{(]+location[})]+/g, () => location)
        .replace(/[{(]+majorRoads[})]+/g, () => roads);

    const cards = (Array.isArray(stored) ? stored : []).filter((card) => card && typeof card === 'object');

    if (showStories && cards.length > 0) {
        return cards.map((card) => ({
            type: fill(card.type) || 'Recovery',
            title: fill(card.location_text),
            description: fill(card.description),
            status: fill(card.status_text),
            icon_name: card.icon_name,
            color_theme: card.color_theme || 'blue',
        }));
    }

    return RECOVERY_EXAMPLES.map((example) => {
        const match = cards.find((card) =>
            card.icon_name === example.icon_name
            && isServiceDescription(card.description)
            && !hasUnconfirmedClaim(fill(card.description), location));
        return match ? { ...example, description: fill(match.description) } : { ...example };
    });
}
