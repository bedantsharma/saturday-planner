// A small built-in list used only when live search fails or returns nothing.
// Prices and hours are approximate and the plan labels them as such.

export interface FallbackPlace {
  name: string;
  area: string;
  category: "outdoors" | "food" | "culture" | "shopping" | "nightlife" | "activity";
  approxCostPerPerson: number;
  saturdayHours: string;
  vegFriendly: boolean;
  crowd: "quiet" | "moderate" | "busy";
  note: string;
}

export const KNOWN_CITIES: { name: string; aliases?: string[] }[] = [
  { name: "Gurugram", aliases: ["gurgaon", "gurugram", "ggn"] },
  { name: "Delhi", aliases: ["delhi", "new delhi", "ncr"] },
  { name: "Bengaluru", aliases: ["bengaluru", "bangalore", "blr"] },
  { name: "Mumbai", aliases: ["mumbai", "bombay"] },
  { name: "Hyderabad", aliases: ["hyderabad", "hyd", "secunderabad"] },
];

export function canonicalCity(city?: string): string | undefined {
  if (!city) return undefined;
  const c = city.trim().toLowerCase();
  return KNOWN_CITIES.find((k) => k.name.toLowerCase() === c || k.aliases?.includes(c))?.name;
}

export const FALLBACK_PLACES: Record<string, FallbackPlace[]> = {
  Gurugram: [
    { name: "Aravalli Biodiversity Park", area: "MG Road / Sector 25", category: "outdoors", approxCostPerPerson: 0, saturdayHours: "06:00-18:30", vegFriendly: true, crowd: "quiet", note: "Free nature walk trails, best early or late afternoon." },
    { name: "Museo Camera", area: "Sector 28", category: "culture", approxCostPerPerson: 300, saturdayHours: "11:00-19:00", vegFriendly: true, crowd: "quiet", note: "Museum of photography with a cafe." },
    { name: "Leisure Valley Park", area: "Sector 29", category: "outdoors", approxCostPerPerson: 0, saturdayHours: "06:00-20:00", vegFriendly: true, crowd: "moderate", note: "Large city park, good for an evening stroll." },
    { name: "Galleria Market", area: "DLF Phase 4", category: "food", approxCostPerPerson: 500, saturdayHours: "11:00-23:00", vegFriendly: true, crowd: "busy", note: "Cafes and casual food, many veg options." },
    { name: "Cyber Hub", area: "DLF Cyber City", category: "nightlife", approxCostPerPerson: 900, saturdayHours: "12:00-00:00", vegFriendly: true, crowd: "busy", note: "Restaurants and live music, busy on Saturday nights." },
    { name: "Damdama Lake", area: "Sohna Road (about 1 hour away)", category: "activity", approxCostPerPerson: 250, saturdayHours: "08:00-18:00", vegFriendly: true, crowd: "moderate", note: "Boating and a lakeside walk, needs a cab." },
  ],
  Delhi: [
    { name: "Lodhi Garden", area: "Lodhi Road", category: "outdoors", approxCostPerPerson: 0, saturdayHours: "06:00-20:00", vegFriendly: true, crowd: "moderate", note: "Free garden with 15th-century tombs." },
    { name: "Sunder Nursery", area: "Nizamuddin", category: "outdoors", approxCostPerPerson: 50, saturdayHours: "07:00-19:00", vegFriendly: true, crowd: "quiet", note: "Restored heritage park, calmer than most." },
    { name: "Humayun's Tomb", area: "Nizamuddin", category: "culture", approxCostPerPerson: 40, saturdayHours: "06:00-18:00", vegFriendly: true, crowd: "moderate", note: "UNESCO site next to Sunder Nursery." },
    { name: "Dilli Haat INA", area: "INA", category: "food", approxCostPerPerson: 400, saturdayHours: "10:30-22:00", vegFriendly: true, crowd: "busy", note: "Crafts and regional food stalls." },
    { name: "Hauz Khas Village", area: "Hauz Khas", category: "nightlife", approxCostPerPerson: 800, saturdayHours: "11:00-00:00", vegFriendly: true, crowd: "busy", note: "Cafes, lake and deer park, lively at night." },
    { name: "National Museum", area: "Janpath", category: "culture", approxCostPerPerson: 50, saturdayHours: "10:00-18:00", vegFriendly: true, crowd: "quiet", note: "Large museum, closed Mondays." },
  ],
  Bengaluru: [
    { name: "Cubbon Park", area: "Central Bengaluru", category: "outdoors", approxCostPerPerson: 0, saturdayHours: "06:00-18:00", vegFriendly: true, crowd: "moderate", note: "Free park, good for a morning walk." },
    { name: "Lalbagh Botanical Garden", area: "Lalbagh", category: "outdoors", approxCostPerPerson: 30, saturdayHours: "06:00-19:00", vegFriendly: true, crowd: "moderate", note: "Botanical garden with a glass house." },
    { name: "National Gallery of Modern Art", area: "Palace Road", category: "culture", approxCostPerPerson: 30, saturdayHours: "10:00-17:00", vegFriendly: true, crowd: "quiet", note: "Modern Indian art in a heritage mansion." },
    { name: "Church Street", area: "MG Road", category: "food", approxCostPerPerson: 600, saturdayHours: "11:00-23:00", vegFriendly: true, crowd: "busy", note: "Bookshops, cafes and pubs." },
    { name: "VV Puram Food Street", area: "Basavanagudi", category: "food", approxCostPerPerson: 300, saturdayHours: "17:00-23:00", vegFriendly: true, crowd: "busy", note: "Evening street food, mostly vegetarian." },
    { name: "Bangalore Palace", area: "Vasanth Nagar", category: "culture", approxCostPerPerson: 300, saturdayHours: "10:00-17:30", vegFriendly: true, crowd: "moderate", note: "Tudor-style palace with audio tour." },
  ],
  Mumbai: [
    { name: "Marine Drive", area: "Churchgate", category: "outdoors", approxCostPerPerson: 0, saturdayHours: "00:00-23:59", vegFriendly: true, crowd: "busy", note: "Sea-front promenade, best at sunset." },
    { name: "Chhatrapati Shivaji Maharaj Vastu Sangrahalaya", area: "Fort", category: "culture", approxCostPerPerson: 150, saturdayHours: "10:15-18:00", vegFriendly: true, crowd: "moderate", note: "Major museum in Kala Ghoda." },
    { name: "Kala Ghoda", area: "Fort", category: "culture", approxCostPerPerson: 600, saturdayHours: "11:00-23:00", vegFriendly: true, crowd: "moderate", note: "Galleries, cafes and street art." },
    { name: "Sanjay Gandhi National Park", area: "Borivali", category: "outdoors", approxCostPerPerson: 100, saturdayHours: "07:30-18:30", vegFriendly: true, crowd: "moderate", note: "Forest trails and Kanheri Caves." },
    { name: "Carter Road Promenade", area: "Bandra West", category: "food", approxCostPerPerson: 500, saturdayHours: "06:00-00:00", vegFriendly: true, crowd: "busy", note: "Sea-facing walk lined with cafes." },
    { name: "Juhu Beach", area: "Juhu", category: "food", approxCostPerPerson: 250, saturdayHours: "00:00-23:59", vegFriendly: true, crowd: "busy", note: "Beach with street food stalls." },
  ],
  Hyderabad: [
    { name: "Golconda Fort", area: "Golconda", category: "culture", approxCostPerPerson: 50, saturdayHours: "09:00-17:30", vegFriendly: true, crowd: "moderate", note: "Hilltop fort, evening sound and light show extra." },
    { name: "Salar Jung Museum", area: "Darushifa", category: "culture", approxCostPerPerson: 50, saturdayHours: "10:00-17:00", vegFriendly: true, crowd: "moderate", note: "Large art collection, closed Fridays." },
    { name: "KBR National Park", area: "Jubilee Hills", category: "outdoors", approxCostPerPerson: 50, saturdayHours: "05:30-18:00", vegFriendly: true, crowd: "quiet", note: "Quiet forest walking loop." },
    { name: "Charminar and Laad Bazaar", area: "Old City", category: "shopping", approxCostPerPerson: 300, saturdayHours: "09:30-21:00", vegFriendly: true, crowd: "busy", note: "Monument and bangle market, very crowded." },
    { name: "Hussain Sagar boating", area: "Necklace Road", category: "activity", approxCostPerPerson: 150, saturdayHours: "09:00-21:00", vegFriendly: true, crowd: "moderate", note: "Boat ride to the Buddha statue." },
    { name: "Shilparamam", area: "Madhapur", category: "culture", approxCostPerPerson: 60, saturdayHours: "10:30-20:30", vegFriendly: true, crowd: "moderate", note: "Crafts village with evening performances." },
  ],
};

export function mapsUrl(name: string, city: string) {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${name}, ${city}`)}`;
}
