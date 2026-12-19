export type StayCategory = "Beach" | "Alpine" | "City";

export interface StayCoordinates {
  lat: number;
  lng: number;
}

export interface StayHost {
  name: string;
  role: string;
  responseTime: string;
  superhost: boolean;
}

export interface StayCheckInOut {
  checkIn: string;
  checkOut: string;
  cancellation: string;
}

export interface SuggestedActivity {
  title: string;
  distance: string;
  duration: string;
}

export interface StayListing {
  id: string;
  slug: string;
  title: string;
  category: StayCategory;
  badge: string;
  location: string;
  coordinates: StayCoordinates;
  pricePerNight: number;
  currency?: string;
  priceSource?: "demo" | "indicative" | "actual";
  cleaningFeeSource?: "demo" | "indicative" | "actual";
  priceInfo?: {
    native_amount: number;
    native_currency: string;
    price_source: "demo" | "indicative" | "actual";
    display_amount: number;
    display_currency: string;
    is_converted: boolean;
    is_estimate: boolean;
    fx_rate_used?: number | null;
    fx_direction?: string | null;
    fx_provider?: string | null;
    fx_as_of?: string | null;
  } | null;
  rating: number;
  reviewCount: number;
  maxGuests: number;
  bedrooms: number;
  bathrooms: number;
  heroImage: string;
  galleryImages: string[];
  shortSummary: string;
  detailedDescription: string;
  amenities: string[];
  highlights: string[];
  houseRules: string[];
  checkInOut: StayCheckInOut;
  host: StayHost;
  suggestedActivities: SuggestedActivity[];
  aiContextTags: string[];
}

export const STAY_LISTINGS: StayListing[] = [
  {
    "id": "stay-01",
    "slug": "manali-deodar-glass-chalet",
    "title": "Deodar Forest Glass Chalet",
    "category": "Alpine",
    "badge": "Himalayan",
    "location": "Manali, Himachal Pradesh, India",
    "coordinates": {
      "lat": 32.2432,
      "lng": 77.1892
    },
    "pricePerNight": 185,
    "rating": 4.94,
    "reviewCount": 148,
    "maxGuests": 4,
    "bedrooms": 2,
    "bathrooms": 2,
    "heroImage": "/images/stays/manali-deodar-glass-chalet.jpg",
    "galleryImages": [
      "/images/stays/manali-deodar-glass-chalet.jpg",
      "/images/stays/shimla-mashobra-cedar-manor.jpg",
      "/images/stays/rishikesh-ganga-cliff-pavilion.jpg"
    ],
    "shortSummary": "Cedar-and-glass mountain sanctuary tucked above Old Manali's apple orchards.",
    "detailedDescription": "Surrounded by towering Himalayan deodars and snow-fed Beas streams, this architect-designed chalet features floor-to-ceiling thermal glass, a cast-iron wood stove, and a heated timber deck overlooking Solang ridges.",
    "amenities": [
      "Wi-Fi 150 Mbps",
      "Fireplace Hearth",
      "Mountain Terrace",
      "Artisan Breakfast",
      "Private Parking",
      "Tea & Coffee Bar"
    ],
    "highlights": [
      "Unobstructed Dhauladhar & Rohtang ridge views",
      "Wood-fired bukhari hearth with seasoned cedar logs",
      "Fiber Wi-Fi & quiet sunlit study loft"
    ],
    "houseRules": [
      "Check-in with valid government photo ID (Aadhaar/Passport)",
      "Quiet hours after 10:30 PM to preserve local serenity",
      "No smoking indoors; designated garden/terrace areas provided"
    ],
    "checkInOut": {
      "checkIn": "2:00 PM",
      "checkOut": "11:00 AM",
      "cancellation": "Flexible — free cancellation up to 48 hours prior"
    },
    "host": {
      "name": "Raghav Thakur",
      "role": "Mountain Architect",
      "responseTime": "Within 20 mins",
      "superhost": true
    },
    "suggestedActivities": [
      {
        "title": "Hadimba Devi Cedar Trail",
        "distance": "10 min walk",
        "duration": "1.5 hours"
      },
      {
        "title": "Solang Valley Ropeway",
        "distance": "25 min drive",
        "duration": "3 hours"
      },
      {
        "title": "Naggar Castle & Art Gallery",
        "distance": "35 min drive",
        "duration": "2.5 hours"
      }
    ],
    "aiContextTags": [
      "mountain-retreat",
      "quiet-workcation",
      "himalayan",
      "himachal-pradesh",
      "manali"
    ]
  },
  {
    "id": "stay-02",
    "slug": "shimla-mashobra-cedar-manor",
    "title": "Mashobra Heritage Cedar Manor",
    "category": "Alpine",
    "badge": "Heritage",
    "location": "Shimla, Himachal Pradesh, India",
    "coordinates": {
      "lat": 31.1325,
      "lng": 77.2311
    },
    "pricePerNight": 210,
    "rating": 4.91,
    "reviewCount": 112,
    "maxGuests": 6,
    "bedrooms": 3,
    "bathrooms": 3,
    "heroImage": "/images/stays/shimla-mashobra-cedar-manor.jpg",
    "galleryImages": [
      "/images/stays/shimla-mashobra-cedar-manor.jpg",
      "/images/stays/rishikesh-ganga-cliff-pavilion.jpg",
      "/images/stays/mukteshwar-nanda-devi-ridge-house.jpg"
    ],
    "shortSummary": "Restored 1920s stone-and-timber estate set inside Mashobra's reserve pine forest.",
    "detailedDescription": "Set away from Mall Road crowds in misty Mashobra, this heritage manor pairs Burmese teak verandas, brass fireplaces, and private orchard walks with warm Himachali dham dining.",
    "amenities": [
      "Wi-Fi 150 Mbps",
      "Fireplace Hearth",
      "Mountain Terrace",
      "Artisan Breakfast",
      "Private Parking",
      "Tea & Coffee Bar"
    ],
    "highlights": [
      "Private 2-acre cedar & apricot orchard",
      "In-house chef for Kangri & Himachali cuisine",
      "Morning guided birding walks"
    ],
    "houseRules": [
      "Check-in with valid government photo ID (Aadhaar/Passport)",
      "Quiet hours after 10:30 PM to preserve local serenity",
      "No smoking indoors; designated garden/terrace areas provided"
    ],
    "checkInOut": {
      "checkIn": "2:00 PM",
      "checkOut": "11:00 AM",
      "cancellation": "Flexible — free cancellation up to 48 hours prior"
    },
    "host": {
      "name": "Meera Kanwar",
      "role": "Heritage Custodian",
      "responseTime": "Within 20 mins",
      "superhost": true
    },
    "suggestedActivities": [
      {
        "title": "Craignano Nature Reserve",
        "distance": "10 min drive",
        "duration": "2 hours"
      },
      {
        "title": "Jakhoo Ridge Sunrise Walk",
        "distance": "25 min drive",
        "duration": "2 hours"
      },
      {
        "title": "Naldehra Golf Glade",
        "distance": "30 min drive",
        "duration": "3 hours"
      }
    ],
    "aiContextTags": [
      "heritage",
      "himalayan",
      "family-friendly",
      "himachal-pradesh",
      "shimla"
    ]
  },
  {
    "id": "stay-03",
    "slug": "rishikesh-ganga-cliff-pavilion",
    "title": "Ganga Cliffside Wellness Pavilion",
    "category": "Alpine",
    "badge": "Wellness",
    "location": "Rishikesh, Uttarakhand, India",
    "coordinates": {
      "lat": 30.129,
      "lng": 78.3204
    },
    "pricePerNight": 195,
    "rating": 4.95,
    "reviewCount": 164,
    "maxGuests": 4,
    "bedrooms": 2,
    "bathrooms": 2,
    "heroImage": "/images/stays/rishikesh-ganga-cliff-pavilion.jpg",
    "galleryImages": [
      "/images/stays/rishikesh-ganga-cliff-pavilion.jpg",
      "/images/stays/mukteshwar-nanda-devi-ridge-house.jpg",
      "/images/stays/gulmarg-meadow-timber-lodge.jpg"
    ],
    "shortSummary": "Sandstone and bamboo riverfront retreat overlooking emerald Himalayan Ganga bends.",
    "detailedDescription": "Elevated above Tapovan's quieter upper banks, this wellness sanctuary offers private yoga decks, Ayurvedic sound-bath sessions, and organic Garhwali farm-to-table meals to the sound of river rapids.",
    "amenities": [
      "Wi-Fi 150 Mbps",
      "Fireplace Hearth",
      "Mountain Terrace",
      "Artisan Breakfast",
      "Private Parking",
      "Tea & Coffee Bar"
    ],
    "highlights": [
      "Private river-facing yoga & meditation shala",
      "Evening Ganga aarti boat transfer",
      "Ayurvedic herbal steam & plunge pool"
    ],
    "houseRules": [
      "Check-in with valid government photo ID (Aadhaar/Passport)",
      "Quiet hours after 10:30 PM to preserve local serenity",
      "No smoking indoors; designated garden/terrace areas provided"
    ],
    "checkInOut": {
      "checkIn": "2:00 PM",
      "checkOut": "11:00 AM",
      "cancellation": "Flexible — free cancellation up to 48 hours prior"
    },
    "host": {
      "name": "Ananya Joshi",
      "role": "Wellness Director",
      "responseTime": "Within 20 mins",
      "superhost": true
    },
    "suggestedActivities": [
      {
        "title": "Neer Garh Waterfall Trek",
        "distance": "15 min drive",
        "duration": "2.5 hours"
      },
      {
        "title": "Triveni Ghat Evening Aarti",
        "distance": "20 min drive",
        "duration": "1.5 hours"
      },
      {
        "title": "Beatles Ashram Heritage Walk",
        "distance": "25 min drive",
        "duration": "2 hours"
      }
    ],
    "aiContextTags": [
      "wellness",
      "riverfront",
      "yoga",
      "uttarakhand",
      "rishikesh"
    ]
  },
  {
    "id": "stay-04",
    "slug": "mukteshwar-nanda-devi-ridge-house",
    "title": "Nanda Devi Ridge Stone House",
    "category": "Alpine",
    "badge": "Himalayan",
    "location": "Mukteshwar, Uttarakhand, India",
    "coordinates": {
      "lat": 29.4722,
      "lng": 79.6479
    },
    "pricePerNight": 165,
    "rating": 4.92,
    "reviewCount": 96,
    "maxGuests": 4,
    "bedrooms": 2,
    "bathrooms": 2,
    "heroImage": "/images/stays/mukteshwar-nanda-devi-ridge-house.jpg",
    "galleryImages": [
      "/images/stays/mukteshwar-nanda-devi-ridge-house.jpg",
      "/images/stays/gulmarg-meadow-timber-lodge.jpg",
      "/images/stays/leh-stok-mudbrick-sanctuary.jpg"
    ],
    "shortSummary": "Kumaoni dry-stone cottage framing 180-degree snowline views of Nanda Devi.",
    "detailedDescription": "Crafted by local Kumaoni masons using slate roofs and reclaimed pine, this peaceful ridge house sits amid plum and peach orchards at 7,500 feet with crystal-clear stargazing skies.",
    "amenities": [
      "Wi-Fi 150 Mbps",
      "Fireplace Hearth",
      "Mountain Terrace",
      "Artisan Breakfast",
      "Private Parking",
      "Tea & Coffee Bar"
    ],
    "highlights": [
      "Direct panoramic sightline to Trishul & Nanda Devi peaks",
      "Outdoor stone firepit for Himalayan starlit nights",
      "Freshly baked sourdough & Kumaoni chutneys"
    ],
    "houseRules": [
      "Check-in with valid government photo ID (Aadhaar/Passport)",
      "Quiet hours after 10:30 PM to preserve local serenity",
      "No smoking indoors; designated garden/terrace areas provided"
    ],
    "checkInOut": {
      "checkIn": "2:00 PM",
      "checkOut": "11:00 AM",
      "cancellation": "Flexible — free cancellation up to 48 hours prior"
    },
    "host": {
      "name": "Devendra Bisht",
      "role": "Orchard Host",
      "responseTime": "Within 20 mins",
      "superhost": true
    },
    "suggestedActivities": [
      {
        "title": "Chauli Ki Jali Cliff",
        "distance": "12 min drive",
        "duration": "1.5 hours"
      },
      {
        "title": "Bhalu Gaad Waterfall Hike",
        "distance": "30 min drive",
        "duration": "3 hours"
      },
      {
        "title": "Sitla Forest Trail",
        "distance": "15 min drive",
        "duration": "2 hours"
      }
    ],
    "aiContextTags": [
      "himalayan",
      "quiet-workcation",
      "stargazing",
      "uttarakhand",
      "mukteshwar"
    ]
  },
  {
    "id": "stay-05",
    "slug": "srinagar-dal-cedar-houseboat",
    "title": "Dal Lake Heritage Cedar Houseboat",
    "category": "City",
    "badge": "Heritage",
    "location": "Srinagar, Jammu & Kashmir, India",
    "coordinates": {
      "lat": 34.1106,
      "lng": 74.8683
    },
    "pricePerNight": 230,
    "rating": 4.96,
    "reviewCount": 178,
    "maxGuests": 4,
    "bedrooms": 2,
    "bathrooms": 2,
    "heroImage": "/images/stays/srinagar-dal-cedar-houseboat.jpg",
    "galleryImages": [
      "/images/stays/srinagar-dal-cedar-houseboat.jpg",
      "/images/stays/amritsar-verandah-heritage-haveli.jpg",
      "/images/stays/patiala-baradari-garden-villa.jpg"
    ],
    "shortSummary": "Hand-carved walnut-wood houseboat moored in the tranquil Nigeen-Dal lotus channel.",
    "detailedDescription": "Built by fourth-generation Kashmiri woodcarvers, this private floating sanctuary features khatamband ceilings, crewel-embroidered lounges, a shikara sundeck, and Wazwan dinners prepared onboard.",
    "amenities": [
      "Wi-Fi 300 Mbps",
      "Heritage Courtyard",
      "Dedicated Workspace",
      "Artisan Breakfast",
      "Air Conditioning",
      "Concierge"
    ],
    "highlights": [
      "Private complimentary dawn shikara market tour",
      "Hand-knotted Kashmiri silk carpets & walnut joinery",
      "Heated suites with copper samovar kahwa service"
    ],
    "houseRules": [
      "Check-in with valid government photo ID (Aadhaar/Passport)",
      "Quiet hours after 10:30 PM to preserve local serenity",
      "No smoking indoors; designated garden/terrace areas provided"
    ],
    "checkInOut": {
      "checkIn": "2:00 PM",
      "checkOut": "11:00 AM",
      "cancellation": "Flexible — free cancellation up to 48 hours prior"
    },
    "host": {
      "name": "Tariq Wangnoo",
      "role": "Houseboat Steward",
      "responseTime": "Within 20 mins",
      "superhost": true
    },
    "suggestedActivities": [
      {
        "title": "Floating Vegetable Market",
        "distance": "15 min shikara",
        "duration": "1.5 hours"
      },
      {
        "title": "Shalimar Bagh Mughal Gardens",
        "distance": "20 min drive",
        "duration": "2 hours"
      },
      {
        "title": "Old City Shah-e-Hamdan Walk",
        "distance": "20 min drive",
        "duration": "2.5 hours"
      }
    ],
    "aiContextTags": [
      "heritage",
      "waterfront",
      "romantic-sunset",
      "jammu-and-kashmir",
      "srinagar"
    ]
  },
  {
    "id": "stay-06",
    "slug": "gulmarg-meadow-timber-lodge",
    "title": "Gulmarg Alpine Timber Lodge",
    "category": "Alpine",
    "badge": "Himalayan",
    "location": "Gulmarg, Jammu & Kashmir, India",
    "coordinates": {
      "lat": 34.0484,
      "lng": 74.3805
    },
    "pricePerNight": 260,
    "rating": 4.93,
    "reviewCount": 89,
    "maxGuests": 6,
    "bedrooms": 3,
    "bathrooms": 3,
    "heroImage": "/images/stays/gulmarg-meadow-timber-lodge.jpg",
    "galleryImages": [
      "/images/stays/gulmarg-meadow-timber-lodge.jpg",
      "/images/stays/leh-stok-mudbrick-sanctuary.jpg",
      "/images/stays/nubra-diskit-dune-pavilion.jpg"
    ],
    "shortSummary": "Ski-in meadow chalet framed by Pir Panjal firs and snow-dusted peaks.",
    "detailedDescription": "Located steps from the Gulmarg Gondola base, this warm timber lodge combines radiant floor heating, a boot-drying mudroom, and fireside Kashmiri kahwa after alpine hikes or powder runs.",
    "amenities": [
      "Wi-Fi 150 Mbps",
      "Fireplace Hearth",
      "Mountain Terrace",
      "Artisan Breakfast",
      "Private Parking",
      "Tea & Coffee Bar"
    ],
    "highlights": [
      "5-minute walk to Gulmarg Gondola Phase 1",
      "Hydronic heated timber floors & fireplace lounge",
      "Guided summer wildflower & winter snowshoe treks"
    ],
    "houseRules": [
      "Check-in with valid government photo ID (Aadhaar/Passport)",
      "Quiet hours after 10:30 PM to preserve local serenity",
      "No smoking indoors; designated garden/terrace areas provided"
    ],
    "checkInOut": {
      "checkIn": "2:00 PM",
      "checkOut": "11:00 AM",
      "cancellation": "Flexible — free cancellation up to 48 hours prior"
    },
    "host": {
      "name": "Zoya Mir",
      "role": "Alpine Concierge",
      "responseTime": "Within 20 mins",
      "superhost": true
    },
    "suggestedActivities": [
      {
        "title": "Gulmarg Gondola Phase 2",
        "distance": "10 min walk",
        "duration": "3 hours"
      },
      {
        "title": "Alpather Lake Ridge Trek",
        "distance": "45 min ascent",
        "duration": "4 hours"
      },
      {
        "title": "St. Mary's Stone Church",
        "distance": "15 min walk",
        "duration": "1 hour"
      }
    ],
    "aiContextTags": [
      "himalayan",
      "alpine",
      "family-friendly",
      "jammu-and-kashmir",
      "gulmarg"
    ]
  },
  {
    "id": "stay-07",
    "slug": "leh-stok-mudbrick-sanctuary",
    "title": "Stok Valley Mudbrick Sanctuary",
    "category": "Alpine",
    "badge": "Himalayan",
    "location": "Leh, Ladakh, India",
    "coordinates": {
      "lat": 34.0725,
      "lng": 77.5471
    },
    "pricePerNight": 225,
    "rating": 4.95,
    "reviewCount": 104,
    "maxGuests": 4,
    "bedrooms": 2,
    "bathrooms": 2,
    "heroImage": "/images/stays/leh-stok-mudbrick-sanctuary.jpg",
    "galleryImages": [
      "/images/stays/leh-stok-mudbrick-sanctuary.jpg",
      "/images/stays/nubra-diskit-dune-pavilion.jpg",
      "/images/stays/morni-hills-pine-crest-retreat.jpg"
    ],
    "shortSummary": "Passive-solar rammed-earth villa facing the Stok Kangri massif and Indus valley.",
    "detailedDescription": "Honoring traditional Ladakhi architecture with thick adobe walls, poplar-beam ceilings, and solar-heated sunrooms, this serene compound offers oxygen-enriched suites and apricot-terrace breakfasts.",
    "amenities": [
      "Wi-Fi 150 Mbps",
      "Fireplace Hearth",
      "Mountain Terrace",
      "Artisan Breakfast",
      "Private Parking",
      "Tea & Coffee Bar"
    ],
    "highlights": [
      "Solar-heated sunroom overlooking Stok Kangri",
      "Traditional Ladakhi thukpa & sea-buckthorn infusions",
      "Oxygen-assisted master suites for effortless acclimatization"
    ],
    "houseRules": [
      "Check-in with valid government photo ID (Aadhaar/Passport)",
      "Quiet hours after 10:30 PM to preserve local serenity",
      "No smoking indoors; designated garden/terrace areas provided"
    ],
    "checkInOut": {
      "checkIn": "2:00 PM",
      "checkOut": "11:00 AM",
      "cancellation": "Flexible — free cancellation up to 48 hours prior"
    },
    "host": {
      "name": "Rigzin Namgyal",
      "role": "Ladakhi Architect",
      "responseTime": "Within 20 mins",
      "superhost": true
    },
    "suggestedActivities": [
      {
        "title": "Stok Palace Museum",
        "distance": "8 min walk",
        "duration": "1.5 hours"
      },
      {
        "title": "Thiksey Monastery Dawn Prayers",
        "distance": "25 min drive",
        "duration": "2.5 hours"
      },
      {
        "title": "Shanti Stupa Sunset",
        "distance": "25 min drive",
        "duration": "1.5 hours"
      }
    ],
    "aiContextTags": [
      "himalayan",
      "wellness",
      "slow-travel",
      "ladakh",
      "leh"
    ]
  },
  {
    "id": "stay-08",
    "slug": "nubra-diskit-dune-pavilion",
    "title": "Nubra Sand Dune Eco Pavilion",
    "category": "Alpine",
    "badge": "Desert",
    "location": "Nubra Valley, Ladakh, India",
    "coordinates": {
      "lat": 34.5517,
      "lng": 77.5562
    },
    "pricePerNight": 240,
    "rating": 4.91,
    "reviewCount": 74,
    "maxGuests": 4,
    "bedrooms": 2,
    "bathrooms": 2,
    "heroImage": "/images/stays/nubra-diskit-dune-pavilion.jpg",
    "galleryImages": [
      "/images/stays/nubra-diskit-dune-pavilion.jpg",
      "/images/stays/morni-hills-pine-crest-retreat.jpg",
      "/images/stays/bandhavgarh-sal-forest-pavilion.jpg"
    ],
    "shortSummary": "High-altitude desert lodge nestled beside Hunder's silver dunes and willow groves.",
    "detailedDescription": "Set in a lush apricot oasis between the Shyok river and Hunder dunes, these luxury stone-and-canvas pavilions deliver astronomical night skies and guided Silk Route excursions.",
    "amenities": [
      "Wi-Fi 150 Mbps",
      "Fireplace Hearth",
      "Mountain Terrace",
      "Artisan Breakfast",
      "Private Parking",
      "Tea & Coffee Bar"
    ],
    "highlights": [
      "Zero light pollution Bortle-1 stargazing deck",
      "Private apricot orchard & glacial stream trail",
      "Curated Turtuk Balti heritage day trips"
    ],
    "houseRules": [
      "Check-in with valid government photo ID (Aadhaar/Passport)",
      "Quiet hours after 10:30 PM to preserve local serenity",
      "No smoking indoors; designated garden/terrace areas provided"
    ],
    "checkInOut": {
      "checkIn": "2:00 PM",
      "checkOut": "11:00 AM",
      "cancellation": "Flexible — free cancellation up to 48 hours prior"
    },
    "host": {
      "name": "Tsering Dorjey",
      "role": "Expedition Host",
      "responseTime": "Within 20 mins",
      "superhost": true
    },
    "suggestedActivities": [
      {
        "title": "Hunder Silver Sand Dunes",
        "distance": "10 min drive",
        "duration": "2 hours"
      },
      {
        "title": "Diskit Maitreya Buddha",
        "distance": "15 min drive",
        "duration": "1.5 hours"
      },
      {
        "title": "Panamik Hot Springs",
        "distance": "45 min drive",
        "duration": "3 hours"
      }
    ],
    "aiContextTags": [
      "desert",
      "himalayan",
      "stargazing",
      "ladakh",
      "nubra"
    ]
  },
  {
    "id": "stay-09",
    "slug": "amritsar-verandah-heritage-haveli",
    "title": "Amritsar Verandah Heritage Haveli",
    "category": "City",
    "badge": "Heritage",
    "location": "Amritsar, Punjab, India",
    "coordinates": {
      "lat": 31.634,
      "lng": 74.8723
    },
    "pricePerNight": 155,
    "rating": 4.92,
    "reviewCount": 134,
    "maxGuests": 4,
    "bedrooms": 2,
    "bathrooms": 2,
    "heroImage": "/images/stays/amritsar-verandah-heritage-haveli.jpg",
    "galleryImages": [
      "/images/stays/amritsar-verandah-heritage-haveli.jpg",
      "/images/stays/patiala-baradari-garden-villa.jpg",
      "/images/stays/udaipur-pichola-lake-haveli.jpg"
    ],
    "shortSummary": "Nanakshahi-brick courtyard haveli minutes from the Golden Temple's marble parikrama.",
    "detailedDescription": "Thoughtfully restored with lime-plaster arches, antique Phulkari textiles, and a shaded neem courtyard, this boutique haveli pairs old-city soul with dawn walks to Harmandir Sahib.",
    "amenities": [
      "Wi-Fi 300 Mbps",
      "Heritage Courtyard",
      "Dedicated Workspace",
      "Artisan Breakfast",
      "Air Conditioning",
      "Concierge"
    ],
    "highlights": [
      "Guided dawn heritage walk to the Golden Temple",
      "Private courtyard tandoor & lassi breakfast",
      "Handcrafted Phulkari & brass interiors"
    ],
    "houseRules": [
      "Check-in with valid government photo ID (Aadhaar/Passport)",
      "Quiet hours after 10:30 PM to preserve local serenity",
      "No smoking indoors; designated garden/terrace areas provided"
    ],
    "checkInOut": {
      "checkIn": "2:00 PM",
      "checkOut": "11:00 AM",
      "cancellation": "Flexible — free cancellation up to 48 hours prior"
    },
    "host": {
      "name": "Gurpreet Gill",
      "role": "Heritage Host",
      "responseTime": "Within 20 mins",
      "superhost": true
    },
    "suggestedActivities": [
      {
        "title": "Harmandir Sahib (Golden Temple)",
        "distance": "10 min walk",
        "duration": "2.5 hours"
      },
      {
        "title": "Partition Museum Town Hall",
        "distance": "12 min walk",
        "duration": "2 hours"
      },
      {
        "title": "Attari-Wagah Retreat Ceremony",
        "distance": "45 min drive",
        "duration": "3 hours"
      }
    ],
    "aiContextTags": [
      "heritage",
      "historic-city",
      "cultural",
      "punjab",
      "amritsar"
    ]
  },
  {
    "id": "stay-10",
    "slug": "patiala-baradari-garden-villa",
    "title": "Baradari Royal Garden Villa",
    "category": "City",
    "badge": "Heritage",
    "location": "Patiala, Punjab, India",
    "coordinates": {
      "lat": 30.3398,
      "lng": 76.3869
    },
    "pricePerNight": 145,
    "rating": 4.86,
    "reviewCount": 68,
    "maxGuests": 6,
    "bedrooms": 3,
    "bathrooms": 3,
    "heroImage": "/images/stays/patiala-baradari-garden-villa.jpg",
    "galleryImages": [
      "/images/stays/patiala-baradari-garden-villa.jpg",
      "/images/stays/udaipur-pichola-lake-haveli.jpg",
      "/images/stays/jaisalmer-sam-sandstone-camp.jpg"
    ],
    "shortSummary": "Columned colonial-era garden bungalow bordering Patiala's historic Baradari trees.",
    "detailedDescription": "Framed by century-old banyan and mango avenues, this spacious heritage villa blends high-ceilinged verandas, bespoke Patiala crafts, and relaxed Punjabi hospitality.",
    "amenities": [
      "Wi-Fi 300 Mbps",
      "Heritage Courtyard",
      "Dedicated Workspace",
      "Artisan Breakfast",
      "Air Conditioning",
      "Concierge"
    ],
    "highlights": [
      "Private lawn breakfast under mango trees",
      "Curated visit to Qila Mubarak & Sheesh Mahal",
      "3 spacious suites for family gatherings"
    ],
    "houseRules": [
      "Check-in with valid government photo ID (Aadhaar/Passport)",
      "Quiet hours after 10:30 PM to preserve local serenity",
      "No smoking indoors; designated garden/terrace areas provided"
    ],
    "checkInOut": {
      "checkIn": "2:00 PM",
      "checkOut": "11:00 AM",
      "cancellation": "Flexible — free cancellation up to 48 hours prior"
    },
    "host": {
      "name": "Harleen Sidhu",
      "role": "Estate Host",
      "responseTime": "Within 20 mins",
      "superhost": true
    },
    "suggestedActivities": [
      {
        "title": "Qila Mubarak Complex",
        "distance": "10 min drive",
        "duration": "2 hours"
      },
      {
        "title": "Baradari Gardens Walk",
        "distance": "5 min walk",
        "duration": "1.5 hours"
      },
      {
        "title": "Sheesh Mahal Museum",
        "distance": "12 min drive",
        "duration": "1.5 hours"
      }
    ],
    "aiContextTags": [
      "heritage",
      "family-friendly",
      "slow-travel",
      "punjab",
      "patiala"
    ]
  },
  {
    "id": "stay-11",
    "slug": "morni-hills-pine-crest-retreat",
    "title": "Morni Hills Pine Crest Retreat",
    "category": "Alpine",
    "badge": "Forest & Mist",
    "location": "Morni Hills, Haryana, India",
    "coordinates": {
      "lat": 30.6904,
      "lng": 77.0815
    },
    "pricePerNight": 135,
    "rating": 4.84,
    "reviewCount": 71,
    "maxGuests": 4,
    "bedrooms": 2,
    "bathrooms": 2,
    "heroImage": "/images/stays/morni-hills-pine-crest-retreat.jpg",
    "galleryImages": [
      "/images/stays/morni-hills-pine-crest-retreat.jpg",
      "/images/stays/bandhavgarh-sal-forest-pavilion.jpg",
      "/images/stays/sasan-gir-mango-orchard-villa.jpg"
    ],
    "shortSummary": "Quiet Shivalik foothill sanctuary overlooking Tikkar Taal's twin lakes.",
    "detailedDescription": "Perched in Haryana's only hill station amid chir pine ridges, this minimalist stone-and-timber retreat offers crisp morning mist, lakeside cycling, and effortless escape from Chandigarh.",
    "amenities": [
      "Wi-Fi 150 Mbps",
      "Fireplace Hearth",
      "Mountain Terrace",
      "Artisan Breakfast",
      "Private Parking",
      "Tea & Coffee Bar"
    ],
    "highlights": [
      "Elevated deck overlooking Tikkar Taal valley",
      "Private bonfire terrace & organic millet breakfasts",
      "1 hour from Chandigarh airport"
    ],
    "houseRules": [
      "Check-in with valid government photo ID (Aadhaar/Passport)",
      "Quiet hours after 10:30 PM to preserve local serenity",
      "No smoking indoors; designated garden/terrace areas provided"
    ],
    "checkInOut": {
      "checkIn": "2:00 PM",
      "checkOut": "11:00 AM",
      "cancellation": "Flexible — free cancellation up to 48 hours prior"
    },
    "host": {
      "name": "Vikramaditya Rao",
      "role": "Hill Host",
      "responseTime": "Within 20 mins",
      "superhost": true
    },
    "suggestedActivities": [
      {
        "title": "Tikkar Taal Lakeside Walk",
        "distance": "10 min drive",
        "duration": "1.5 hours"
      },
      {
        "title": "Morni Fort Heritage Point",
        "distance": "15 min walk",
        "duration": "1 hour"
      },
      {
        "title": "Morni Birding Trail",
        "distance": "20 min walk",
        "duration": "2 hours"
      }
    ],
    "aiContextTags": [
      "forest-mist",
      "weekend-escape",
      "quiet-workcation",
      "haryana",
      "morni-hills"
    ]
  },
  {
    "id": "stay-12",
    "slug": "udaipur-pichola-lake-haveli",
    "title": "Lake Pichola White Marble Haveli",
    "category": "City",
    "badge": "Heritage",
    "location": "Udaipur, Rajasthan, India",
    "coordinates": {
      "lat": 24.5764,
      "lng": 73.6795
    },
    "pricePerNight": 295,
    "rating": 4.97,
    "reviewCount": 214,
    "maxGuests": 4,
    "bedrooms": 2,
    "bathrooms": 2,
    "heroImage": "/images/stays/udaipur-pichola-lake-haveli.jpg",
    "galleryImages": [
      "/images/stays/udaipur-pichola-lake-haveli.jpg",
      "/images/stays/jaisalmer-sam-sandstone-camp.jpg",
      "/images/stays/varanasi-assi-ghat-stone-house.jpg"
    ],
    "shortSummary": "18th-century Mewari lakeside haveli with jharokha balconies facing the City Palace.",
    "detailedDescription": "Carved from white Banswara marble and hand-painted with mineral frescoes, this intimate lakeside sanctuary offers candlelit rooftop dining above Lake Pichola and private sunset boat charters.",
    "amenities": [
      "Wi-Fi 300 Mbps",
      "Heritage Courtyard",
      "Dedicated Workspace",
      "Artisan Breakfast",
      "Air Conditioning",
      "Concierge"
    ],
    "highlights": [
      "Rooftop plunge terrace facing Jag Mandir & City Palace",
      "Private twilight wooden boat cruise on Pichola",
      "Artisan Mewari thali & rooftop spice cocktails"
    ],
    "houseRules": [
      "Check-in with valid government photo ID (Aadhaar/Passport)",
      "Quiet hours after 10:30 PM to preserve local serenity",
      "No smoking indoors; designated garden/terrace areas provided"
    ],
    "checkInOut": {
      "checkIn": "2:00 PM",
      "checkOut": "11:00 AM",
      "cancellation": "Flexible — free cancellation up to 48 hours prior"
    },
    "host": {
      "name": "Devika Rathore",
      "role": "Royal Historian",
      "responseTime": "Within 20 mins",
      "superhost": true
    },
    "suggestedActivities": [
      {
        "title": "City Palace & Crystal Gallery",
        "distance": "8 min walk",
        "duration": "2.5 hours"
      },
      {
        "title": "Lake Pichola Sunset Boat",
        "distance": "5 min walk",
        "duration": "1.5 hours"
      },
      {
        "title": "Sajjangarh Monsoon Palace",
        "distance": "25 min drive",
        "duration": "2 hours"
      }
    ],
    "aiContextTags": [
      "heritage",
      "romantic-sunset",
      "luxury",
      "rajasthan",
      "udaipur"
    ]
  },
  {
    "id": "stay-13",
    "slug": "jaisalmer-sam-sandstone-camp",
    "title": "Thar Sandstone Desert Sanctuary",
    "category": "City",
    "badge": "Desert",
    "location": "Jaisalmer, Rajasthan, India",
    "coordinates": {
      "lat": 26.8358,
      "lng": 70.5882
    },
    "pricePerNight": 245,
    "rating": 4.94,
    "reviewCount": 156,
    "maxGuests": 4,
    "bedrooms": 2,
    "bathrooms": 2,
    "heroImage": "/images/stays/jaisalmer-sam-sandstone-camp.jpg",
    "galleryImages": [
      "/images/stays/jaisalmer-sam-sandstone-camp.jpg",
      "/images/stays/varanasi-assi-ghat-stone-house.jpg",
      "/images/stays/agra-taj-east-garden-villa.jpg"
    ],
    "shortSummary": "Golden-sandstone desert pavilion set amid private rolling Thar dunes.",
    "detailedDescription": "Far removed from noisy tourist camps, these architectural Jaisalmer-stone suites feature sunken courtyard plunge pools, camel-back dune picnics, and Manganiyar folk music around copper braziers.",
    "amenities": [
      "Wi-Fi 300 Mbps",
      "Heritage Courtyard",
      "Dedicated Workspace",
      "Artisan Breakfast",
      "Air Conditioning",
      "Concierge"
    ],
    "highlights": [
      "Private uncrowded Thar desert dune access",
      "Evening Manganiyar folk concert under the Milky Way",
      "Golden-stone courtyard with desert plunge pool"
    ],
    "houseRules": [
      "Check-in with valid government photo ID (Aadhaar/Passport)",
      "Quiet hours after 10:30 PM to preserve local serenity",
      "No smoking indoors; designated garden/terrace areas provided"
    ],
    "checkInOut": {
      "checkIn": "2:00 PM",
      "checkOut": "11:00 AM",
      "cancellation": "Flexible — free cancellation up to 48 hours prior"
    },
    "host": {
      "name": "Bhanwar Singh",
      "role": "Desert Curator",
      "responseTime": "Within 20 mins",
      "superhost": true
    },
    "suggestedActivities": [
      {
        "title": "Private Dune Sundowner",
        "distance": "5 min walk",
        "duration": "2 hours"
      },
      {
        "title": "Jaisalmer Sonar Fort Tour",
        "distance": "40 min drive",
        "duration": "3 hours"
      },
      {
        "title": "Kuldhara Abandoned Village",
        "distance": "25 min drive",
        "duration": "1.5 hours"
      }
    ],
    "aiContextTags": [
      "desert",
      "stargazing",
      "romantic-sunset",
      "rajasthan",
      "jaisalmer"
    ]
  },
  {
    "id": "stay-14",
    "slug": "varanasi-assi-ghat-stone-house",
    "title": "Assi Ghat Riverfront Stone House",
    "category": "City",
    "badge": "Heritage",
    "location": "Varanasi, Uttar Pradesh, India",
    "coordinates": {
      "lat": 25.2889,
      "lng": 83.0063
    },
    "pricePerNight": 180,
    "rating": 4.93,
    "reviewCount": 141,
    "maxGuests": 4,
    "bedrooms": 2,
    "bathrooms": 2,
    "heroImage": "/images/stays/varanasi-assi-ghat-stone-house.jpg",
    "galleryImages": [
      "/images/stays/varanasi-assi-ghat-stone-house.jpg",
      "/images/stays/agra-taj-east-garden-villa.jpg",
      "/images/stays/khajuraho-ken-river-stone-estate.jpg"
    ],
    "shortSummary": "Restored Chunar-sandstone townhouse steps from Assi Ghat's dawn music and boats.",
    "detailedDescription": "Designed around a tranquil tulsi courtyard with carved wooden pillars and a high river-breeze terrace, this Kashi residence offers private sunrise rowboats and Banarasi silk weaver visits.",
    "amenities": [
      "Wi-Fi 300 Mbps",
      "Heritage Courtyard",
      "Dedicated Workspace",
      "Artisan Breakfast",
      "Air Conditioning",
      "Concierge"
    ],
    "highlights": [
      "Sunrise boat excursion along the 84 ghats",
      "Rooftop terrace overlooking the sacred Ganga bend",
      "Curated Banarasi handloom & classical sitar evening"
    ],
    "houseRules": [
      "Check-in with valid government photo ID (Aadhaar/Passport)",
      "Quiet hours after 10:30 PM to preserve local serenity",
      "No smoking indoors; designated garden/terrace areas provided"
    ],
    "checkInOut": {
      "checkIn": "2:00 PM",
      "checkOut": "11:00 AM",
      "cancellation": "Flexible — free cancellation up to 48 hours prior"
    },
    "host": {
      "name": "Siddharth Pandey",
      "role": "Kashi Scholar",
      "responseTime": "Within 20 mins",
      "superhost": true
    },
    "suggestedActivities": [
      {
        "title": "Subah-e-Banaras Dawn Aarti",
        "distance": "4 min walk",
        "duration": "1.5 hours"
      },
      {
        "title": "Private Ghat Rowboat",
        "distance": "5 min walk",
        "duration": "2 hours"
      },
      {
        "title": "Sarnath Buddhist Stupa",
        "distance": "35 min drive",
        "duration": "2.5 hours"
      }
    ],
    "aiContextTags": [
      "heritage",
      "riverfront",
      "cultural",
      "uttar-pradesh",
      "varanasi"
    ]
  },
  {
    "id": "stay-15",
    "slug": "agra-taj-east-garden-villa",
    "title": "Taj East Mughal Garden Villa",
    "category": "City",
    "badge": "Heritage",
    "location": "Agra, Uttar Pradesh, India",
    "coordinates": {
      "lat": 27.1695,
      "lng": 78.0531
    },
    "pricePerNight": 215,
    "rating": 4.91,
    "reviewCount": 128,
    "maxGuests": 4,
    "bedrooms": 2,
    "bathrooms": 2,
    "heroImage": "/images/stays/agra-taj-east-garden-villa.jpg",
    "galleryImages": [
      "/images/stays/agra-taj-east-garden-villa.jpg",
      "/images/stays/khajuraho-ken-river-stone-estate.jpg",
      "/images/stays/kutch-dhordo-bhunga-sanctuary.jpg"
    ],
    "shortSummary": "Charbagh-inspired red-sandstone villa 900 meters from the Taj Mahal's East Gate.",
    "detailedDescription": "Set within a walled frangipani and fountain garden, this serene sanctuary pairs pietra-dura marble craftsmanship with early-morning Taj entry concierge and twilight Mehtab Bagh views.",
    "amenities": [
      "Wi-Fi 300 Mbps",
      "Heritage Courtyard",
      "Dedicated Workspace",
      "Artisan Breakfast",
      "Air Conditioning",
      "Concierge"
    ],
    "highlights": [
      "10-minute walk to Taj Mahal East Gate at sunrise",
      "Private Mughal charbagh courtyard & plunge pool",
      "In-house marble inlay workshop demonstration"
    ],
    "houseRules": [
      "Check-in with valid government photo ID (Aadhaar/Passport)",
      "Quiet hours after 10:30 PM to preserve local serenity",
      "No smoking indoors; designated garden/terrace areas provided"
    ],
    "checkInOut": {
      "checkIn": "2:00 PM",
      "checkOut": "11:00 AM",
      "cancellation": "Flexible — free cancellation up to 48 hours prior"
    },
    "host": {
      "name": "Farhan Qureshi",
      "role": "Architectural Host",
      "responseTime": "Within 20 mins",
      "superhost": true
    },
    "suggestedActivities": [
      {
        "title": "Taj Mahal Sunrise Entry",
        "distance": "10 min walk",
        "duration": "2.5 hours"
      },
      {
        "title": "Mehtab Bagh Sunset View",
        "distance": "20 min drive",
        "duration": "1.5 hours"
      },
      {
        "title": "Agra Fort Diwan-i-Khas",
        "distance": "15 min drive",
        "duration": "2 hours"
      }
    ],
    "aiContextTags": [
      "heritage",
      "historic-city",
      "romantic-sunset",
      "uttar-pradesh",
      "agra"
    ]
  },
  {
    "id": "stay-16",
    "slug": "bandhavgarh-sal-forest-pavilion",
    "title": "Bandhavgarh Sal Forest Pavilion",
    "category": "Alpine",
    "badge": "Forest & Mist",
    "location": "Bandhavgarh, Madhya Pradesh, India",
    "coordinates": {
      "lat": 23.7024,
      "lng": 81.0247
    },
    "pricePerNight": 275,
    "rating": 4.96,
    "reviewCount": 119,
    "maxGuests": 4,
    "bedrooms": 2,
    "bathrooms": 2,
    "heroImage": "/images/stays/bandhavgarh-sal-forest-pavilion.jpg",
    "galleryImages": [
      "/images/stays/bandhavgarh-sal-forest-pavilion.jpg",
      "/images/stays/sasan-gir-mango-orchard-villa.jpg",
      "/images/stays/mahabaleshwar-panchgani-tableland-chalet.jpg"
    ],
    "shortSummary": "Earthen luxury wilderness lodge bordering Bandhavgarh's Tala tiger reserve buffer.",
    "detailedDescription": "Crafted from local Gond-inspired mud plaster and bamboo, each private machaan villa overlooks a wild grass meadow frequented by spotted deer, langurs, and peacock flocks.",
    "amenities": [
      "Wi-Fi 150 Mbps",
      "Fireplace Hearth",
      "Mountain Terrace",
      "Artisan Breakfast",
      "Private Parking",
      "Tea & Coffee Bar"
    ],
    "highlights": [
      "Naturalist-led Tala & Magdhi safari planning",
      "Private machaan starbed & outdoor stone bath",
      "Gond art studio & village pottery walks"
    ],
    "houseRules": [
      "Check-in with valid government photo ID (Aadhaar/Passport)",
      "Quiet hours after 10:30 PM to preserve local serenity",
      "No smoking indoors; designated garden/terrace areas provided"
    ],
    "checkInOut": {
      "checkIn": "2:00 PM",
      "checkOut": "11:00 AM",
      "cancellation": "Flexible — free cancellation up to 48 hours prior"
    },
    "host": {
      "name": "Karanveer Baghel",
      "role": "Head Naturalist",
      "responseTime": "Within 20 mins",
      "superhost": true
    },
    "suggestedActivities": [
      {
        "title": "Bandhavgarh Morning Safari",
        "distance": "12 min drive",
        "duration": "4 hours"
      },
      {
        "title": "Bandhavgarh Fort Hill Walk",
        "distance": "20 min drive",
        "duration": "2.5 hours"
      },
      {
        "title": "Gond Artisan Village Visit",
        "distance": "15 min drive",
        "duration": "1.5 hours"
      }
    ],
    "aiContextTags": [
      "forest-mist",
      "wildlife",
      "slow-travel",
      "madhya-pradesh",
      "bandhavgarh"
    ]
  },
  {
    "id": "stay-17",
    "slug": "khajuraho-ken-river-stone-estate",
    "title": "Ken River Sandstone Estate",
    "category": "City",
    "badge": "Heritage",
    "location": "Khajuraho, Madhya Pradesh, India",
    "coordinates": {
      "lat": 24.8318,
      "lng": 79.9199
    },
    "pricePerNight": 160,
    "rating": 4.89,
    "reviewCount": 84,
    "maxGuests": 4,
    "bedrooms": 2,
    "bathrooms": 2,
    "heroImage": "/images/stays/khajuraho-ken-river-stone-estate.jpg",
    "galleryImages": [
      "/images/stays/khajuraho-ken-river-stone-estate.jpg",
      "/images/stays/kutch-dhordo-bhunga-sanctuary.jpg",
      "/images/stays/hampi-tungabhadra-boulder-pavilion.jpg"
    ],
    "shortSummary": "Sculptural Bundeli sandstone retreat set between Khajuraho temples and Panna gorges.",
    "detailedDescription": "Surrounded by mahua trees and quiet lotus ponds, this boutique estate features hand-chiseled colonnades, Ayurvedic courtyard therapies, and sunset excursions to Raneh Canyon.",
    "amenities": [
      "Wi-Fi 300 Mbps",
      "Heritage Courtyard",
      "Dedicated Workspace",
      "Artisan Breakfast",
      "Air Conditioning",
      "Concierge"
    ],
    "highlights": [
      "10 minutes from Western Group of Temples",
      "Private lotus pond deck & Bundeli culinary nights",
      "Day safaris to Panna National Park"
    ],
    "houseRules": [
      "Check-in with valid government photo ID (Aadhaar/Passport)",
      "Quiet hours after 10:30 PM to preserve local serenity",
      "No smoking indoors; designated garden/terrace areas provided"
    ],
    "checkInOut": {
      "checkIn": "2:00 PM",
      "checkOut": "11:00 AM",
      "cancellation": "Flexible — free cancellation up to 48 hours prior"
    },
    "host": {
      "name": "Nandini Bundela",
      "role": "Heritage Curator",
      "responseTime": "Within 20 mins",
      "superhost": true
    },
    "suggestedActivities": [
      {
        "title": "Western Group of Temples",
        "distance": "10 min drive",
        "duration": "2.5 hours"
      },
      {
        "title": "Raneh Falls Basalt Canyon",
        "distance": "30 min drive",
        "duration": "2 hours"
      },
      {
        "title": "Panna Tiger Reserve",
        "distance": "35 min drive",
        "duration": "4 hours"
      }
    ],
    "aiContextTags": [
      "heritage",
      "cultural",
      "slow-travel",
      "madhya-pradesh",
      "khajuraho"
    ]
  },
  {
    "id": "stay-18",
    "slug": "kutch-dhordo-bhunga-sanctuary",
    "title": "White Rann Artisan Bhunga Sanctuary",
    "category": "City",
    "badge": "Desert",
    "location": "Rann of Kutch, Gujarat, India",
    "coordinates": {
      "lat": 23.8355,
      "lng": 69.5271
    },
    "pricePerNight": 175,
    "rating": 4.92,
    "reviewCount": 118,
    "maxGuests": 4,
    "bedrooms": 2,
    "bathrooms": 2,
    "heroImage": "/images/stays/kutch-dhordo-bhunga-sanctuary.jpg",
    "galleryImages": [
      "/images/stays/kutch-dhordo-bhunga-sanctuary.jpg",
      "/images/stays/hampi-tungabhadra-boulder-pavilion.jpg",
      "/images/stays/hyderabad-jubilee-deccan-courtyard.jpg"
    ],
    "shortSummary": "Traditional mud-mirror bhunga villas on the edge of Kutch's luminous salt desert.",
    "detailedDescription": "Built with circular Kutchi mud-and-lippan mirror work that stays naturally cool, this artisan compound connects travelers directly with Rogan painters, Ajrakh block printers, and full-moon Rann walks.",
    "amenities": [
      "Wi-Fi 300 Mbps",
      "Heritage Courtyard",
      "Dedicated Workspace",
      "Artisan Breakfast",
      "Air Conditioning",
      "Concierge"
    ],
    "highlights": [
      "Hand-crafted lippan mirror art interiors",
      "Private sunset drive onto the White Salt Rann",
      "Authentic Kutchi bajra rotla & curd feasts"
    ],
    "houseRules": [
      "Check-in with valid government photo ID (Aadhaar/Passport)",
      "Quiet hours after 10:30 PM to preserve local serenity",
      "No smoking indoors; designated garden/terrace areas provided"
    ],
    "checkInOut": {
      "checkIn": "2:00 PM",
      "checkOut": "11:00 AM",
      "cancellation": "Flexible — free cancellation up to 48 hours prior"
    },
    "host": {
      "name": "Jignesh Jadeja",
      "role": "Craft Curator",
      "responseTime": "Within 20 mins",
      "superhost": true
    },
    "suggestedActivities": [
      {
        "title": "Great Rann Salt Flats Sunset",
        "distance": "15 min drive",
        "duration": "2 hours"
      },
      {
        "title": "Bhujodi & Ajrakhpur Craft Trail",
        "distance": "45 min drive",
        "duration": "3 hours"
      },
      {
        "title": "Kalo Dungar Black Hill",
        "distance": "50 min drive",
        "duration": "2.5 hours"
      }
    ],
    "aiContextTags": [
      "desert",
      "cultural",
      "stargazing",
      "gujarat",
      "kutch"
    ]
  },
  {
    "id": "stay-19",
    "slug": "sasan-gir-mango-orchard-villa",
    "title": "Gir Mango Orchard Stone Villa",
    "category": "Alpine",
    "badge": "Forest & Mist",
    "location": "Sasan Gir, Gujarat, India",
    "coordinates": {
      "lat": 21.1702,
      "lng": 70.5985
    },
    "pricePerNight": 190,
    "rating": 4.9,
    "reviewCount": 92,
    "maxGuests": 6,
    "bedrooms": 3,
    "bathrooms": 3,
    "heroImage": "/images/stays/sasan-gir-mango-orchard-villa.jpg",
    "galleryImages": [
      "/images/stays/sasan-gir-mango-orchard-villa.jpg",
      "/images/stays/mahabaleshwar-panchgani-tableland-chalet.jpg",
      "/images/stays/coorg-pollibetta-coffee-estate.jpg"
    ],
    "shortSummary": "Kesar mango orchard homestead bordering the last sanctuary of the Asiatic lion.",
    "detailedDescription": "Set inside 12 acres of fragrant Kesar mango groves along the Hiran river, this limestone homestead combines open-air dining pavilions with naturalist-guided Gir forest drives.",
    "amenities": [
      "Wi-Fi 150 Mbps",
      "Fireplace Hearth",
      "Mountain Terrace",
      "Artisan Breakfast",
      "Private Parking",
      "Tea & Coffee Bar"
    ],
    "highlights": [
      "Private 12-acre Kesar mango & riverine grove",
      "Dawn Devalia & Gir Jungle Trail permits",
      "Warm Kathiyawadi farm-to-table dinners"
    ],
    "houseRules": [
      "Check-in with valid government photo ID (Aadhaar/Passport)",
      "Quiet hours after 10:30 PM to preserve local serenity",
      "No smoking indoors; designated garden/terrace areas provided"
    ],
    "checkInOut": {
      "checkIn": "2:00 PM",
      "checkOut": "11:00 AM",
      "cancellation": "Flexible — free cancellation up to 48 hours prior"
    },
    "host": {
      "name": "Pranav Gohil",
      "role": "Wildlife Host",
      "responseTime": "Within 20 mins",
      "superhost": true
    },
    "suggestedActivities": [
      {
        "title": "Gir Forest Morning Safari",
        "distance": "15 min drive",
        "duration": "3.5 hours"
      },
      {
        "title": "Devalia Safari Park",
        "distance": "20 min drive",
        "duration": "2 hours"
      },
      {
        "title": "Somnath Coastal Temple",
        "distance": "55 min drive",
        "duration": "3 hours"
      }
    ],
    "aiContextTags": [
      "wildlife",
      "forest-mist",
      "family-friendly",
      "gujarat",
      "gir"
    ]
  },
  {
    "id": "stay-20",
    "slug": "alibaug-mandwa-coconut-villa",
    "title": "Mandwa Coconut Grove Pool Villa",
    "category": "Beach",
    "badge": "Coastal",
    "location": "Alibaug, Maharashtra, India",
    "coordinates": {
      "lat": 18.8027,
      "lng": 72.8781
    },
    "pricePerNight": 280,
    "rating": 4.94,
    "reviewCount": 162,
    "maxGuests": 6,
    "bedrooms": 3,
    "bathrooms": 3,
    "heroImage": "/images/stays/alibaug-mandwa-coconut-villa.jpg",
    "galleryImages": [
      "/images/stays/alibaug-mandwa-coconut-villa.jpg",
      "/images/stays/assagao-portuguese-laterite-house.jpg",
      "/images/stays/agonda-palolem-palm-cove-villa.jpg"
    ],
    "shortSummary": "Tropical-modernist laterite villa 15 minutes from Mandwa Jetty's Mumbai ferry.",
    "detailedDescription": "Shaded by tall coconut palms and frangipani, this breezy coastal estate features a 45-foot lap pool, sunken outdoor bar, and seamless weekend access via Ro-Ro ferry from South Mumbai.",
    "amenities": [
      "Wi-Fi 200 Mbps",
      "Coastal Deck",
      "Artisan Breakfast",
      "Air Conditioning",
      "Private Parking",
      "Outdoor Rain Shower"
    ],
    "highlights": [
      "15 min from Mandwa Jetty & M2M Ro-Ro ferry",
      "45-ft saltwater lap pool & outdoor pizza oven",
      "In-house Konkani seafood & solkadhi chef"
    ],
    "houseRules": [
      "Check-in with valid government photo ID (Aadhaar/Passport)",
      "Quiet hours after 10:30 PM to preserve local serenity",
      "No smoking indoors; designated garden/terrace areas provided"
    ],
    "checkInOut": {
      "checkIn": "2:00 PM",
      "checkOut": "11:00 AM",
      "cancellation": "Flexible — free cancellation up to 48 hours prior"
    },
    "host": {
      "name": "Rohan Deshmukh",
      "role": "Coastal Architect",
      "responseTime": "Within 20 mins",
      "superhost": true
    },
    "suggestedActivities": [
      {
        "title": "Mandwa Beach Sunset Walk",
        "distance": "8 min walk",
        "duration": "1.5 hours"
      },
      {
        "title": "Kolaba Sea Fort Low-Tide Walk",
        "distance": "25 min drive",
        "duration": "2 hours"
      },
      {
        "title": "Kihim Birding Beach",
        "distance": "15 min drive",
        "duration": "1.5 hours"
      }
    ],
    "aiContextTags": [
      "coastal",
      "weekend-escape",
      "family-friendly",
      "maharashtra",
      "alibaug"
    ]
  },
  {
    "id": "stay-21",
    "slug": "mahabaleshwar-panchgani-tableland-chalet",
    "title": "Panchgani Tableland Mist Chalet",
    "category": "Alpine",
    "badge": "Forest & Mist",
    "location": "Panchgani, Maharashtra, India",
    "coordinates": {
      "lat": 17.924,
      "lng": 73.7995
    },
    "pricePerNight": 195,
    "rating": 4.91,
    "reviewCount": 108,
    "maxGuests": 4,
    "bedrooms": 2,
    "bathrooms": 2,
    "heroImage": "/images/stays/mahabaleshwar-panchgani-tableland-chalet.jpg",
    "galleryImages": [
      "/images/stays/mahabaleshwar-panchgani-tableland-chalet.jpg",
      "/images/stays/coorg-pollibetta-coffee-estate.jpg",
      "/images/stays/munnar-high-range-tea-bungalow.jpg"
    ],
    "shortSummary": "Basalt-stone Sahyadri cliff retreat overlooking Krishna valley and strawberry farms.",
    "detailedDescription": "Perched along a quiet Western Ghats spur between Panchgani and Mahabaleshwar, this misty chalet offers wrap-around monsoon verandas, wood-burning hearths, and fresh berry breakfasts.",
    "amenities": [
      "Wi-Fi 150 Mbps",
      "Fireplace Hearth",
      "Mountain Terrace",
      "Artisan Breakfast",
      "Private Parking",
      "Tea & Coffee Bar"
    ],
    "highlights": [
      "Sweeping Krishna Valley & Dhom Dam views",
      "Organic strawberry & mulberry farm walks",
      "Quiet fiber-connected study for Mumbai escapes"
    ],
    "houseRules": [
      "Check-in with valid government photo ID (Aadhaar/Passport)",
      "Quiet hours after 10:30 PM to preserve local serenity",
      "No smoking indoors; designated garden/terrace areas provided"
    ],
    "checkInOut": {
      "checkIn": "2:00 PM",
      "checkOut": "11:00 AM",
      "cancellation": "Flexible — free cancellation up to 48 hours prior"
    },
    "host": {
      "name": "Sonal Kulkarni",
      "role": "Ghats Host",
      "responseTime": "Within 20 mins",
      "superhost": true
    },
    "suggestedActivities": [
      {
        "title": "Table Land Volcanic Plateau",
        "distance": "10 min drive",
        "duration": "1.5 hours"
      },
      {
        "title": "Arthur's Seat Cliff Point",
        "distance": "30 min drive",
        "duration": "2 hours"
      },
      {
        "title": "Mapro Berry Orchard",
        "distance": "12 min drive",
        "duration": "1.5 hours"
      }
    ],
    "aiContextTags": [
      "forest-mist",
      "weekend-escape",
      "quiet-workcation",
      "maharashtra",
      "panchgani"
    ]
  },
  {
    "id": "stay-22",
    "slug": "assagao-portuguese-laterite-house",
    "title": "Assagao Indo-Portuguese Villa",
    "category": "Beach",
    "badge": "Heritage",
    "location": "Assagao, Goa, India",
    "coordinates": {
      "lat": 15.5955,
      "lng": 73.7675
    },
    "pricePerNight": 250,
    "rating": 4.96,
    "reviewCount": 195,
    "maxGuests": 6,
    "bedrooms": 3,
    "bathrooms": 3,
    "heroImage": "/images/stays/assagao-portuguese-laterite-house.jpg",
    "galleryImages": [
      "/images/stays/assagao-portuguese-laterite-house.jpg",
      "/images/stays/agonda-palolem-palm-cove-villa.jpg",
      "/images/stays/alleppey-vembanad-backwater-villa.jpg"
    ],
    "shortSummary": "Restored 19th-century coral-laterite bungalow with oyster-shell windows in Assagao.",
    "detailedDescription": "Tucked down a quiet bougainvillea lane in North Goa's greenest village, this heritage villa pairs antique Burma teak balcoes, an emerald courtyard pool, and artisanal cafes within walking distance.",
    "amenities": [
      "Wi-Fi 200 Mbps",
      "Coastal Deck",
      "Artisan Breakfast",
      "Air Conditioning",
      "Private Parking",
      "Outdoor Rain Shower"
    ],
    "highlights": [
      "Private emerald tiled courtyard plunge pool",
      "Restored oyster-shell carepa windows & teak beams",
      "Steps from Assagao's finest bakeries & galleries"
    ],
    "houseRules": [
      "Check-in with valid government photo ID (Aadhaar/Passport)",
      "Quiet hours after 10:30 PM to preserve local serenity",
      "No smoking indoors; designated garden/terrace areas provided"
    ],
    "checkInOut": {
      "checkIn": "2:00 PM",
      "checkOut": "11:00 AM",
      "cancellation": "Flexible — free cancellation up to 48 hours prior"
    },
    "host": {
      "name": "Clara D'Souza",
      "role": "Goan Conservationist",
      "responseTime": "Within 20 mins",
      "superhost": true
    },
    "suggestedActivities": [
      {
        "title": "Vagator & Chapora Sunset Cliff",
        "distance": "12 min drive",
        "duration": "2 hours"
      },
      {
        "title": "Assagao Boutique Cafe Trail",
        "distance": "5 min walk",
        "duration": "2 hours"
      },
      {
        "title": "Fontainhas Latin Quarter",
        "distance": "30 min drive",
        "duration": "2.5 hours"
      }
    ],
    "aiContextTags": [
      "coastal",
      "heritage",
      "quiet-workcation",
      "goa",
      "assagao"
    ]
  },
  {
    "id": "stay-23",
    "slug": "agonda-palolem-palm-cove-villa",
    "title": "Agonda Palm Cove Beach Villa",
    "category": "Beach",
    "badge": "Coastal",
    "location": "Agonda, Goa, India",
    "coordinates": {
      "lat": 15.0445,
      "lng": 73.9873
    },
    "pricePerNight": 220,
    "rating": 4.95,
    "reviewCount": 174,
    "maxGuests": 4,
    "bedrooms": 2,
    "bathrooms": 2,
    "heroImage": "/images/stays/agonda-palolem-palm-cove-villa.jpg",
    "galleryImages": [
      "/images/stays/agonda-palolem-palm-cove-villa.jpg",
      "/images/stays/alleppey-vembanad-backwater-villa.jpg",
      "/images/stays/mahabalipuram-coromandel-stone-villa.jpg"
    ],
    "shortSummary": "Barefoot beachfront teak pavilion directly on South Goa's quietest turtle-nesting bay.",
    "detailedDescription": "Designed for deep coastal stillness away from crowded party strips, this beachfront sanctuary opens straight onto golden Agonda sands with hammock decks, kayak gear, and sunset Goan fish curry.",
    "amenities": [
      "Wi-Fi 200 Mbps",
      "Coastal Deck",
      "Artisan Breakfast",
      "Air Conditioning",
      "Private Parking",
      "Outdoor Rain Shower"
    ],
    "highlights": [
      "Direct private path onto Agonda's golden crescent",
      "Complimentary sea kayaks & dawn dolphin spotting",
      "Zero-plastic coastal architecture & outdoor showers"
    ],
    "houseRules": [
      "Check-in with valid government photo ID (Aadhaar/Passport)",
      "Quiet hours after 10:30 PM to preserve local serenity",
      "No smoking indoors; designated garden/terrace areas provided"
    ],
    "checkInOut": {
      "checkIn": "2:00 PM",
      "checkOut": "11:00 AM",
      "cancellation": "Flexible — free cancellation up to 48 hours prior"
    },
    "host": {
      "name": "Nikhil Naik",
      "role": "Coastal Host",
      "responseTime": "Within 20 mins",
      "superhost": true
    },
    "suggestedActivities": [
      {
        "title": "Cola Lagoon Kayak Excursion",
        "distance": "15 min drive",
        "duration": "2 hours"
      },
      {
        "title": "Cabo de Rama Sea Fort",
        "distance": "25 min drive",
        "duration": "2 hours"
      },
      {
        "title": "Palolem Silent Sunset Walk",
        "distance": "15 min drive",
        "duration": "1.5 hours"
      }
    ],
    "aiContextTags": [
      "coastal",
      "romantic-sunset",
      "slow-travel",
      "goa",
      "agonda"
    ]
  },
  {
    "id": "stay-24",
    "slug": "coorg-pollibetta-coffee-estate",
    "title": "Coorg Rainforest Coffee Estate",
    "category": "Alpine",
    "badge": "Tea & Coffee Estates",
    "location": "Coorg, Karnataka, India",
    "coordinates": {
      "lat": 12.2389,
      "lng": 75.9324
    },
    "pricePerNight": 205,
    "rating": 4.96,
    "reviewCount": 186,
    "maxGuests": 4,
    "bedrooms": 2,
    "bathrooms": 2,
    "heroImage": "/images/stays/coorg-pollibetta-coffee-estate.jpg",
    "galleryImages": [
      "/images/stays/coorg-pollibetta-coffee-estate.jpg",
      "/images/stays/munnar-high-range-tea-bungalow.jpg",
      "/images/stays/ooty-nilgiri-stone-conservatory.jpg"
    ],
    "shortSummary": "100-acre shade-grown Arabica and pepper plantation bungalow in southern Kodagu.",
    "detailedDescription": "Waking to Malabar whistling thrushes and roasting Arabica aroma, this Kodava planter's bungalow blends wraparound verandas, private forest trails, and authentic pandi curry & bamboo-shoot suppers.",
    "amenities": [
      "Wi-Fi 150 Mbps",
      "Fireplace Hearth",
      "Mountain Terrace",
      "Artisan Breakfast",
      "Private Parking",
      "Tea & Coffee Bar"
    ],
    "highlights": [
      "Private guided bean-to-cup coffee roasting session",
      "Mist-filled rainforest & cardamom stream trails",
      "Authentic Kodava heritage dining on the veranda"
    ],
    "houseRules": [
      "Check-in with valid government photo ID (Aadhaar/Passport)",
      "Quiet hours after 10:30 PM to preserve local serenity",
      "No smoking indoors; designated garden/terrace areas provided"
    ],
    "checkInOut": {
      "checkIn": "2:00 PM",
      "checkOut": "11:00 AM",
      "cancellation": "Flexible — free cancellation up to 48 hours prior"
    },
    "host": {
      "name": "Bopanna Cariappa",
      "role": "Third-Gen Planter",
      "responseTime": "Within 20 mins",
      "superhost": true
    },
    "suggestedActivities": [
      {
        "title": "Dubare Elephant & River Camp",
        "distance": "25 min drive",
        "duration": "2.5 hours"
      },
      {
        "title": "Abbey Falls Rainforest Walk",
        "distance": "40 min drive",
        "duration": "2 hours"
      },
      {
        "title": "Estate Birding & Pepper Trail",
        "distance": "On property",
        "duration": "1.5 hours"
      }
    ],
    "aiContextTags": [
      "tea-coffee-estates",
      "forest-mist",
      "slow-travel",
      "karnataka",
      "coorg"
    ]
  },
  {
    "id": "stay-25",
    "slug": "hampi-tungabhadra-boulder-pavilion",
    "title": "Hampi Boulder & Heritage Pavilion",
    "category": "City",
    "badge": "Heritage",
    "location": "Hampi, Karnataka, India",
    "coordinates": {
      "lat": 15.335,
      "lng": 76.46
    },
    "pricePerNight": 185,
    "rating": 4.93,
    "reviewCount": 129,
    "maxGuests": 4,
    "bedrooms": 2,
    "bathrooms": 2,
    "heroImage": "/images/stays/hampi-tungabhadra-boulder-pavilion.jpg",
    "galleryImages": [
      "/images/stays/hampi-tungabhadra-boulder-pavilion.jpg",
      "/images/stays/hyderabad-jubilee-deccan-courtyard.jpg",
      "/images/stays/warangal-kakatiya-lake-pavilion.jpg"
    ],
    "shortSummary": "Minimalist granite-boulder sanctuary facing Hampi's UNESCO Vijayanagara ruins.",
    "detailedDescription": "Nestled among dramatic russet granite boulders and banana plantations across the Tungabhadra river, this architectural retreat pairs shaded stone courtyards with dawn heritage cycling.",
    "amenities": [
      "Wi-Fi 300 Mbps",
      "Heritage Courtyard",
      "Dedicated Workspace",
      "Artisan Breakfast",
      "Air Conditioning",
      "Concierge"
    ],
    "highlights": [
      "Private sunrise coracle & boulder-temple walks",
      "Natural granite rock-pool cooled by tamarind shade",
      "Expert archaeologist-led Vijayanagara itineraries"
    ],
    "houseRules": [
      "Check-in with valid government photo ID (Aadhaar/Passport)",
      "Quiet hours after 10:30 PM to preserve local serenity",
      "No smoking indoors; designated garden/terrace areas provided"
    ],
    "checkInOut": {
      "checkIn": "2:00 PM",
      "checkOut": "11:00 AM",
      "cancellation": "Flexible — free cancellation up to 48 hours prior"
    },
    "host": {
      "name": "Kavya Hegde",
      "role": "Heritage Guide",
      "responseTime": "Within 20 mins",
      "superhost": true
    },
    "suggestedActivities": [
      {
        "title": "Virupaksha & Vittala Stone Chariot",
        "distance": "15 min drive",
        "duration": "3 hours"
      },
      {
        "title": "Matanga Hill Sunrise Climb",
        "distance": "10 min walk",
        "duration": "1.5 hours"
      },
      {
        "title": "Sanapur Coracle River Ride",
        "distance": "12 min drive",
        "duration": "1.5 hours"
      }
    ],
    "aiContextTags": [
      "heritage",
      "historic-city",
      "slow-travel",
      "karnataka",
      "hampi"
    ]
  },
  {
    "id": "stay-26",
    "slug": "munnar-high-range-tea-bungalow",
    "title": "Munnar High-Range Tea Bungalow",
    "category": "Alpine",
    "badge": "Tea & Coffee Estates",
    "location": "Munnar, Kerala, India",
    "coordinates": {
      "lat": 10.0889,
      "lng": 77.0595
    },
    "pricePerNight": 210,
    "rating": 4.97,
    "reviewCount": 203,
    "maxGuests": 4,
    "bedrooms": 2,
    "bathrooms": 2,
    "heroImage": "/images/stays/munnar-high-range-tea-bungalow.jpg",
    "galleryImages": [
      "/images/stays/munnar-high-range-tea-bungalow.jpg",
      "/images/stays/ooty-nilgiri-stone-conservatory.jpg",
      "/images/stays/araku-eastern-ghats-coffee-lodge.jpg"
    ],
    "shortSummary": "1930s stone planter's bungalow floating above emerald Munnar tea ridges at 6,000 ft.",
    "detailedDescription": "Surrounded by manicured undulating tea gardens and cloud-kissed shola forests, this colonial-era bungalow offers fireplace lounges, private tea-tasting sessions, and misty dawn treks.",
    "amenities": [
      "Wi-Fi 150 Mbps",
      "Fireplace Hearth",
      "Mountain Terrace",
      "Artisan Breakfast",
      "Private Parking",
      "Tea & Coffee Bar"
    ],
    "highlights": [
      "Private orthodox & white tea tasting with master blenders",
      "Uninterrupted misty tea-valley terrace views",
      "Guided Eravikulam & shola ridge walks"
    ],
    "houseRules": [
      "Check-in with valid government photo ID (Aadhaar/Passport)",
      "Quiet hours after 10:30 PM to preserve local serenity",
      "No smoking indoors; designated garden/terrace areas provided"
    ],
    "checkInOut": {
      "checkIn": "2:00 PM",
      "checkOut": "11:00 AM",
      "cancellation": "Flexible — free cancellation up to 48 hours prior"
    },
    "host": {
      "name": "Thomas Mathew",
      "role": "Estate Manager",
      "responseTime": "Within 20 mins",
      "superhost": true
    },
    "suggestedActivities": [
      {
        "title": "Kolukkumalai Sunrise Tea Ridge",
        "distance": "45 min jeep",
        "duration": "3.5 hours"
      },
      {
        "title": "Eravikulam National Park",
        "distance": "25 min drive",
        "duration": "2.5 hours"
      },
      {
        "title": "Lockhart Tea Museum Trail",
        "distance": "15 min drive",
        "duration": "1.5 hours"
      }
    ],
    "aiContextTags": [
      "tea-coffee-estates",
      "forest-mist",
      "romantic-sunset",
      "kerala",
      "munnar"
    ]
  },
  {
    "id": "stay-27",
    "slug": "alleppey-vembanad-backwater-villa",
    "title": "Vembanad Backwater Heritage Villa",
    "category": "Beach",
    "badge": "Backwaters",
    "location": "Alleppey, Kerala, India",
    "coordinates": {
      "lat": 9.5469,
      "lng": 76.3827
    },
    "pricePerNight": 225,
    "rating": 4.95,
    "reviewCount": 167,
    "maxGuests": 4,
    "bedrooms": 2,
    "bathrooms": 2,
    "heroImage": "/images/stays/alleppey-vembanad-backwater-villa.jpg",
    "galleryImages": [
      "/images/stays/alleppey-vembanad-backwater-villa.jpg",
      "/images/stays/mahabalipuram-coromandel-stone-villa.jpg",
      "/images/stays/visakhapatnam-rushikonda-bay-villa.jpg"
    ],
    "shortSummary": "Nalukettu-style teakwood waterfront villa on a quiet peninsula of Vembanad Lake.",
    "detailedDescription": "Accessible by private wooden vallam boat, this traditional Kerala courtyard home features carved jackfruit-wood pillars, a lakeside infinity pool, and Ayurvedic abhyanga therapies.",
    "amenities": [
      "Wi-Fi 200 Mbps",
      "Coastal Deck",
      "Artisan Breakfast",
      "Air Conditioning",
      "Private Parking",
      "Outdoor Rain Shower"
    ],
    "highlights": [
      "Complimentary sunset shikara cruise through narrow canals",
      "Traditional Kerala sadhya & karimeen pollichathu",
      "Lakeside Ayurvedic spa pavilion"
    ],
    "houseRules": [
      "Check-in with valid government photo ID (Aadhaar/Passport)",
      "Quiet hours after 10:30 PM to preserve local serenity",
      "No smoking indoors; designated garden/terrace areas provided"
    ],
    "checkInOut": {
      "checkIn": "2:00 PM",
      "checkOut": "11:00 AM",
      "cancellation": "Flexible — free cancellation up to 48 hours prior"
    },
    "host": {
      "name": "Lakshmi Menon",
      "role": "Ayurveda & Host",
      "responseTime": "Within 20 mins",
      "superhost": true
    },
    "suggestedActivities": [
      {
        "title": "Private Backwater Canal Cruise",
        "distance": "On jetty",
        "duration": "2.5 hours"
      },
      {
        "title": "Kumarakom Bird Sanctuary",
        "distance": "20 min boat",
        "duration": "2 hours"
      },
      {
        "title": "Marari Quiet Beach",
        "distance": "25 min drive",
        "duration": "2 hours"
      }
    ],
    "aiContextTags": [
      "backwaters",
      "wellness",
      "slow-travel",
      "kerala",
      "alleppey"
    ]
  },
  {
    "id": "stay-28",
    "slug": "ooty-nilgiri-stone-conservatory",
    "title": "Nilgiri Shola & Tea Conservatory",
    "category": "Alpine",
    "badge": "Tea & Coffee Estates",
    "location": "Ooty, Tamil Nadu, India",
    "coordinates": {
      "lat": 11.4102,
      "lng": 76.695
    },
    "pricePerNight": 185,
    "rating": 4.92,
    "reviewCount": 132,
    "maxGuests": 4,
    "bedrooms": 2,
    "bathrooms": 2,
    "heroImage": "/images/stays/ooty-nilgiri-stone-conservatory.jpg",
    "galleryImages": [
      "/images/stays/ooty-nilgiri-stone-conservatory.jpg",
      "/images/stays/araku-eastern-ghats-coffee-lodge.jpg",
      "/images/stays/darjeeling-glenburn-ridge-estate.jpg"
    ],
    "shortSummary": "Glass-conservatory heritage cottage overlooking Ooty's Avalanche & Nilgiri peaks.",
    "detailedDescription": "Set amid wild rhododendron and eucalyptus groves near Lovedale, this warm stone conservatory features a sunlit botanical dining room, crackling hearths, and vintage Nilgiri Mountain Railway excursions.",
    "amenities": [
      "Wi-Fi 150 Mbps",
      "Fireplace Hearth",
      "Mountain Terrace",
      "Artisan Breakfast",
      "Private Parking",
      "Tea & Coffee Bar"
    ],
    "highlights": [
      "Sunlit glass conservatory & rose garden",
      "Curated Nilgiri Mountain Toy Train tickets",
      "Homemade Nilgiri frost-tea & Toda embroidery"
    ],
    "houseRules": [
      "Check-in with valid government photo ID (Aadhaar/Passport)",
      "Quiet hours after 10:30 PM to preserve local serenity",
      "No smoking indoors; designated garden/terrace areas provided"
    ],
    "checkInOut": {
      "checkIn": "2:00 PM",
      "checkOut": "11:00 AM",
      "cancellation": "Flexible — free cancellation up to 48 hours prior"
    },
    "host": {
      "name": "Arjun Krishnan",
      "role": "Botanical Host",
      "responseTime": "Within 20 mins",
      "superhost": true
    },
    "suggestedActivities": [
      {
        "title": "Nilgiri Mountain Toy Train",
        "distance": "15 min drive",
        "duration": "2 hours"
      },
      {
        "title": "Avalanche Emerald Lake",
        "distance": "40 min drive",
        "duration": "3 hours"
      },
      {
        "title": "Ooty Botanical Gardens",
        "distance": "12 min drive",
        "duration": "1.5 hours"
      }
    ],
    "aiContextTags": [
      "tea-coffee-estates",
      "himalayan",
      "heritage",
      "tamil-nadu",
      "ooty"
    ]
  },
  {
    "id": "stay-29",
    "slug": "mahabalipuram-coromandel-stone-villa",
    "title": "Coromandel Pallava Stone Villa",
    "category": "Beach",
    "badge": "Coastal",
    "location": "Mahabalipuram, Tamil Nadu, India",
    "coordinates": {
      "lat": 12.6208,
      "lng": 80.1945
    },
    "pricePerNight": 200,
    "rating": 4.91,
    "reviewCount": 119,
    "maxGuests": 4,
    "bedrooms": 2,
    "bathrooms": 2,
    "heroImage": "/images/stays/mahabalipuram-coromandel-stone-villa.jpg",
    "galleryImages": [
      "/images/stays/mahabalipuram-coromandel-stone-villa.jpg",
      "/images/stays/visakhapatnam-rushikonda-bay-villa.jpg",
      "/images/stays/puri-konark-marine-drive-villa.jpg"
    ],
    "shortSummary": "Granite-carved beachfront sanctuary minutes from Mahabalipuram's UNESCO Shore Temple.",
    "detailedDescription": "Inspired by Pallava rock-cut architecture, this breezy coastal villa sits steps from Bay of Bengal surf breaks, with an internal courtyard pool and fresh Chettinad coastal breakfasts.",
    "amenities": [
      "Wi-Fi 200 Mbps",
      "Coastal Deck",
      "Artisan Breakfast",
      "Air Conditioning",
      "Private Parking",
      "Outdoor Rain Shower"
    ],
    "highlights": [
      "5-minute coastal walk to Shore Temple sunrise",
      "Hand-carved granite courtyard & saltwater pool",
      "Private surfing & sculptor studio tours"
    ],
    "houseRules": [
      "Check-in with valid government photo ID (Aadhaar/Passport)",
      "Quiet hours after 10:30 PM to preserve local serenity",
      "No smoking indoors; designated garden/terrace areas provided"
    ],
    "checkInOut": {
      "checkIn": "2:00 PM",
      "checkOut": "11:00 AM",
      "cancellation": "Flexible — free cancellation up to 48 hours prior"
    },
    "host": {
      "name": "Priya Sundaram",
      "role": "Coastal Curator",
      "responseTime": "Within 20 mins",
      "superhost": true
    },
    "suggestedActivities": [
      {
        "title": "Shore Temple & Five Rathas",
        "distance": "8 min walk",
        "duration": "2 hours"
      },
      {
        "title": "Surfing Lesson at Covelong",
        "distance": "20 min drive",
        "duration": "2 hours"
      },
      {
        "title": "Dakshinachitra Craft Village",
        "distance": "25 min drive",
        "duration": "2.5 hours"
      }
    ],
    "aiContextTags": [
      "coastal",
      "heritage",
      "cultural",
      "tamil-nadu",
      "mahabalipuram"
    ]
  },
  {
    "id": "stay-30",
    "slug": "hyderabad-jubilee-deccan-courtyard",
    "title": "Deccan Basalt Courtyard Residence",
    "category": "City",
    "badge": "Heritage",
    "location": "Hyderabad, Telangana, India",
    "coordinates": {
      "lat": 17.4326,
      "lng": 78.4071
    },
    "pricePerNight": 170,
    "rating": 4.9,
    "reviewCount": 114,
    "maxGuests": 4,
    "bedrooms": 2,
    "bathrooms": 2,
    "heroImage": "/images/stays/hyderabad-jubilee-deccan-courtyard.jpg",
    "galleryImages": [
      "/images/stays/hyderabad-jubilee-deccan-courtyard.jpg",
      "/images/stays/warangal-kakatiya-lake-pavilion.jpg",
      "/images/stays/bodh-gaya-lotus-monastery-retreat.jpg"
    ],
    "shortSummary": "Architectural Deccan-stone residence with frangipani courtyards in Jubilee Hills.",
    "detailedDescription": "Combining raw Hyderabad granite, Bidriware accents, and lush indoor water courts, this tranquil city residence places Golconda Fort, Charminar heritage walks, and Banjara dining within easy reach.",
    "amenities": [
      "Wi-Fi 300 Mbps",
      "Heritage Courtyard",
      "Dedicated Workspace",
      "Artisan Breakfast",
      "Air Conditioning",
      "Concierge"
    ],
    "highlights": [
      "Serene basalt water courtyard & fiber workspace",
      "Curated Old City Charminar & pearl bazaar tour",
      "Private Hyderabadi dum biryani chef night"
    ],
    "houseRules": [
      "Check-in with valid government photo ID (Aadhaar/Passport)",
      "Quiet hours after 10:30 PM to preserve local serenity",
      "No smoking indoors; designated garden/terrace areas provided"
    ],
    "checkInOut": {
      "checkIn": "2:00 PM",
      "checkOut": "11:00 AM",
      "cancellation": "Flexible — free cancellation up to 48 hours prior"
    },
    "host": {
      "name": "Farah Siddiqui",
      "role": "Deccan Host",
      "responseTime": "Within 20 mins",
      "superhost": true
    },
    "suggestedActivities": [
      {
        "title": "Golconda Fort Sound & Sunset",
        "distance": "20 min drive",
        "duration": "2.5 hours"
      },
      {
        "title": "Chowmahalla Palace & Laad Bazaar",
        "distance": "30 min drive",
        "duration": "3 hours"
      },
      {
        "title": "KBR National Park Morning Walk",
        "distance": "5 min walk",
        "duration": "1.5 hours"
      }
    ],
    "aiContextTags": [
      "historic-city",
      "quiet-workcation",
      "heritage",
      "telangana",
      "hyderabad"
    ]
  },
  {
    "id": "stay-31",
    "slug": "warangal-kakatiya-lake-pavilion",
    "title": "Ramappa Kakatiya Lake Pavilion",
    "category": "City",
    "badge": "Heritage",
    "location": "Warangal, Telangana, India",
    "coordinates": {
      "lat": 18.2593,
      "lng": 79.9433
    },
    "pricePerNight": 130,
    "rating": 4.86,
    "reviewCount": 58,
    "maxGuests": 4,
    "bedrooms": 2,
    "bathrooms": 2,
    "heroImage": "/images/stays/warangal-kakatiya-lake-pavilion.jpg",
    "galleryImages": [
      "/images/stays/warangal-kakatiya-lake-pavilion.jpg",
      "/images/stays/bodh-gaya-lotus-monastery-retreat.jpg",
      "/images/stays/neermahal-rudrasagar-palace-retreat.jpg"
    ],
    "shortSummary": "Lakeside terracotta-and-stone retreat near UNESCO-listed Ramappa Temple.",
    "detailedDescription": "Overlooking the serene 13th-century Ramappa reservoir, this peaceful heritage pavilion celebrates Kakatiya stone craftsmanship, handloom Durrie weaving, and quiet lakeside sunsets.",
    "amenities": [
      "Wi-Fi 300 Mbps",
      "Heritage Courtyard",
      "Dedicated Workspace",
      "Artisan Breakfast",
      "Air Conditioning",
      "Concierge"
    ],
    "highlights": [
      "10 minutes from UNESCO Ramappa Temple",
      "Private lakeside sit-out & Telia Rumal craft tour",
      "Organic Telangana millet & spice dinners"
    ],
    "houseRules": [
      "Check-in with valid government photo ID (Aadhaar/Passport)",
      "Quiet hours after 10:30 PM to preserve local serenity",
      "No smoking indoors; designated garden/terrace areas provided"
    ],
    "checkInOut": {
      "checkIn": "2:00 PM",
      "checkOut": "11:00 AM",
      "cancellation": "Flexible — free cancellation up to 48 hours prior"
    },
    "host": {
      "name": "Srinivas Reddy",
      "role": "Heritage Steward",
      "responseTime": "Within 20 mins",
      "superhost": true
    },
    "suggestedActivities": [
      {
        "title": "Ramappa Temple Sculpture Tour",
        "distance": "10 min drive",
        "duration": "2 hours"
      },
      {
        "title": "Laknavaram Suspension Bridge",
        "distance": "35 min drive",
        "duration": "2 hours"
      },
      {
        "title": "Warangal Fort Gateways",
        "distance": "50 min drive",
        "duration": "2.5 hours"
      }
    ],
    "aiContextTags": [
      "heritage",
      "slow-travel",
      "cultural",
      "telangana",
      "warangal"
    ]
  },
  {
    "id": "stay-32",
    "slug": "araku-eastern-ghats-coffee-lodge",
    "title": "Araku Valley Tribal Coffee Lodge",
    "category": "Alpine",
    "badge": "Tea & Coffee Estates",
    "location": "Araku Valley, Andhra Pradesh, India",
    "coordinates": {
      "lat": 18.3273,
      "lng": 82.8775
    },
    "pricePerNight": 140,
    "rating": 4.91,
    "reviewCount": 94,
    "maxGuests": 4,
    "bedrooms": 2,
    "bathrooms": 2,
    "heroImage": "/images/stays/araku-eastern-ghats-coffee-lodge.jpg",
    "galleryImages": [
      "/images/stays/araku-eastern-ghats-coffee-lodge.jpg",
      "/images/stays/darjeeling-glenburn-ridge-estate.jpg",
      "/images/stays/kalimpong-pine-orchid-homestead.jpg"
    ],
    "shortSummary": "Misty Eastern Ghats cedar lodge surrounded by organic Araku shade-coffee terraces.",
    "detailedDescription": "Tucked at 3,200 feet in the lush Eastern Ghats, this eco-conscious lodge pairs bamboo-and-stone suites with specialty Araku coffee tastings, Borra limestone caves, and tribal Dhimsa folk evenings.",
    "amenities": [
      "Wi-Fi 150 Mbps",
      "Fireplace Hearth",
      "Mountain Terrace",
      "Artisan Breakfast",
      "Private Parking",
      "Tea & Coffee Bar"
    ],
    "highlights": [
      "Single-origin Araku Valley coffee cupping experience",
      "Misty valley views & bamboo-chicken hearth dining",
      "Scenic glass-domed Vistadome rail arrival support"
    ],
    "houseRules": [
      "Check-in with valid government photo ID (Aadhaar/Passport)",
      "Quiet hours after 10:30 PM to preserve local serenity",
      "No smoking indoors; designated garden/terrace areas provided"
    ],
    "checkInOut": {
      "checkIn": "2:00 PM",
      "checkOut": "11:00 AM",
      "cancellation": "Flexible — free cancellation up to 48 hours prior"
    },
    "host": {
      "name": "Harsha Varma",
      "role": "Coffee Cultivator",
      "responseTime": "Within 20 mins",
      "superhost": true
    },
    "suggestedActivities": [
      {
        "title": "Borra Limestone Caves",
        "distance": "35 min drive",
        "duration": "2.5 hours"
      },
      {
        "title": "Araku Tribal & Coffee Museum",
        "distance": "10 min drive",
        "duration": "1.5 hours"
      },
      {
        "title": "Katiki Waterfall Trek",
        "distance": "30 min drive",
        "duration": "2 hours"
      }
    ],
    "aiContextTags": [
      "tea-coffee-estates",
      "forest-mist",
      "slow-travel",
      "andhra-pradesh",
      "araku"
    ]
  },
  {
    "id": "stay-33",
    "slug": "visakhapatnam-rushikonda-bay-villa",
    "title": "Rushikonda Cliffside Bay Villa",
    "category": "Beach",
    "badge": "Coastal",
    "location": "Visakhapatnam, Andhra Pradesh, India",
    "coordinates": {
      "lat": 17.7825,
      "lng": 83.3853
    },
    "pricePerNight": 165,
    "rating": 4.89,
    "reviewCount": 102,
    "maxGuests": 4,
    "bedrooms": 2,
    "bathrooms": 2,
    "heroImage": "/images/stays/visakhapatnam-rushikonda-bay-villa.jpg",
    "galleryImages": [
      "/images/stays/visakhapatnam-rushikonda-bay-villa.jpg",
      "/images/stays/puri-konark-marine-drive-villa.jpg",
      "/images/stays/chilika-mangalajodi-lagoon-lodge.jpg"
    ],
    "shortSummary": "Breezy whitewashed coastal villa overlooking Rushikonda's crescent Blue Flag bay.",
    "detailedDescription": "Perched where the Eastern Ghats tumble straight into the Bay of Bengal, this sunlit villa offers ocean-facing balconies, coastal Andhra seafood, and dawn walks along Rushikonda's golden sands.",
    "amenities": [
      "Wi-Fi 200 Mbps",
      "Coastal Deck",
      "Artisan Breakfast",
      "Air Conditioning",
      "Private Parking",
      "Outdoor Rain Shower"
    ],
    "highlights": [
      "Panoramic Bay of Bengal sunrise terrace",
      "5 minutes from Rushikonda Blue Flag beach",
      "Day trips to Thotlakonda Buddhist hilltop ruins"
    ],
    "houseRules": [
      "Check-in with valid government photo ID (Aadhaar/Passport)",
      "Quiet hours after 10:30 PM to preserve local serenity",
      "No smoking indoors; designated garden/terrace areas provided"
    ],
    "checkInOut": {
      "checkIn": "2:00 PM",
      "checkOut": "11:00 AM",
      "cancellation": "Flexible — free cancellation up to 48 hours prior"
    },
    "host": {
      "name": "Divya Raju",
      "role": "Coastal Host",
      "responseTime": "Within 20 mins",
      "superhost": true
    },
    "suggestedActivities": [
      {
        "title": "Rushikonda Beach & Kayaking",
        "distance": "5 min walk",
        "duration": "2 hours"
      },
      {
        "title": "Thotlakonda Buddhist Ruins",
        "distance": "12 min drive",
        "duration": "1.5 hours"
      },
      {
        "title": "Kailasagiri Ropeway Ridge",
        "distance": "18 min drive",
        "duration": "2 hours"
      }
    ],
    "aiContextTags": [
      "coastal",
      "weekend-escape",
      "romantic-sunset",
      "andhra-pradesh",
      "visakhapatnam"
    ]
  },
  {
    "id": "stay-34",
    "slug": "puri-konark-marine-drive-villa",
    "title": "Konark Marine Drive Coastal Villa",
    "category": "Beach",
    "badge": "Coastal",
    "location": "Puri, Odisha, India",
    "coordinates": {
      "lat": 19.8321,
      "lng": 85.9482
    },
    "pricePerNight": 160,
    "rating": 4.9,
    "reviewCount": 97,
    "maxGuests": 4,
    "bedrooms": 2,
    "bathrooms": 2,
    "heroImage": "/images/stays/puri-konark-marine-drive-villa.jpg",
    "galleryImages": [
      "/images/stays/puri-konark-marine-drive-villa.jpg",
      "/images/stays/chilika-mangalajodi-lagoon-lodge.jpg",
      "/images/stays/majuli-brahmaputra-bamboo-villa.jpg"
    ],
    "shortSummary": "Casuarina-shaded coastal villa between Puri's golden shore and Konark Sun Temple.",
    "detailedDescription": "Surrounded by whispering casuarina groves along the serene Puri-Konark Marine Drive, this laterite-stone villa blends Raghurajpur pattachitra art with private beach access.",
    "amenities": [
      "Wi-Fi 200 Mbps",
      "Coastal Deck",
      "Artisan Breakfast",
      "Air Conditioning",
      "Private Parking",
      "Outdoor Rain Shower"
    ],
    "highlights": [
      "Quiet casuarina-lined beach 3 minutes on foot",
      "Guided Raghurajpur pattachitra artisan village visit",
      "Fresh coastal Odia chhena poda & prawn curries"
    ],
    "houseRules": [
      "Check-in with valid government photo ID (Aadhaar/Passport)",
      "Quiet hours after 10:30 PM to preserve local serenity",
      "No smoking indoors; designated garden/terrace areas provided"
    ],
    "checkInOut": {
      "checkIn": "2:00 PM",
      "checkOut": "11:00 AM",
      "cancellation": "Flexible — free cancellation up to 48 hours prior"
    },
    "host": {
      "name": "Subhashree Mohanty",
      "role": "Artisan Host",
      "responseTime": "Within 20 mins",
      "superhost": true
    },
    "suggestedActivities": [
      {
        "title": "Konark Sun Temple Sunrise",
        "distance": "20 min drive",
        "duration": "2 hours"
      },
      {
        "title": "Raghurajpur Artisan Village",
        "distance": "25 min drive",
        "duration": "2 hours"
      },
      {
        "title": "Puri Golden Blue Flag Beach",
        "distance": "15 min drive",
        "duration": "1.5 hours"
      }
    ],
    "aiContextTags": [
      "coastal",
      "heritage",
      "cultural",
      "odisha",
      "puri"
    ]
  },
  {
    "id": "stay-35",
    "slug": "chilika-mangalajodi-lagoon-lodge",
    "title": "Chilika Lagoon Birders Sanctuary",
    "category": "Beach",
    "badge": "Backwaters",
    "location": "Chilika Lake, Odisha, India",
    "coordinates": {
      "lat": 19.9142,
      "lng": 85.4241
    },
    "pricePerNight": 150,
    "rating": 4.92,
    "reviewCount": 81,
    "maxGuests": 4,
    "bedrooms": 2,
    "bathrooms": 2,
    "heroImage": "/images/stays/chilika-mangalajodi-lagoon-lodge.jpg",
    "galleryImages": [
      "/images/stays/chilika-mangalajodi-lagoon-lodge.jpg",
      "/images/stays/majuli-brahmaputra-bamboo-villa.jpg",
      "/images/stays/loktak-phumdi-floating-pavilion.jpg"
    ],
    "shortSummary": "Eco-timber wetland lodge on Asia's largest brackish-water lagoon at Mangalajodi.",
    "detailedDescription": "Designed with zero-impact elevated walkways over reed beds, this serene sanctuary offers silent dawn country-boat safaris among thousands of migratory flamingos, painted storks, and Irrawaddy dolphins.",
    "amenities": [
      "Wi-Fi 200 Mbps",
      "Coastal Deck",
      "Artisan Breakfast",
      "Air Conditioning",
      "Private Parking",
      "Outdoor Rain Shower"
    ],
    "highlights": [
      "Dawn silent oar-boat birding & dolphin excursions",
      "Elevated sunset deck over Chilika reed marshes",
      "Community-led conservation hospitality"
    ],
    "houseRules": [
      "Check-in with valid government photo ID (Aadhaar/Passport)",
      "Quiet hours after 10:30 PM to preserve local serenity",
      "No smoking indoors; designated garden/terrace areas provided"
    ],
    "checkInOut": {
      "checkIn": "2:00 PM",
      "checkOut": "11:00 AM",
      "cancellation": "Flexible — free cancellation up to 48 hours prior"
    },
    "host": {
      "name": "Biswajit Patnaik",
      "role": "Wetland Naturalist",
      "responseTime": "Within 20 mins",
      "superhost": true
    },
    "suggestedActivities": [
      {
        "title": "Mangalajodi Dawn Bird Safari",
        "distance": "5 min jetty",
        "duration": "3 hours"
      },
      {
        "title": "Satapada Irrawaddy Dolphins",
        "distance": "40 min boat",
        "duration": "2.5 hours"
      },
      {
        "title": "Kalijai Island Temple",
        "distance": "35 min boat",
        "duration": "2 hours"
      }
    ],
    "aiContextTags": [
      "backwaters",
      "wildlife",
      "slow-travel",
      "odisha",
      "chilika"
    ]
  },
  {
    "id": "stay-36",
    "slug": "darjeeling-glenburn-ridge-estate",
    "title": "Darjeeling Himalayan Tea Estate",
    "category": "Alpine",
    "badge": "Tea & Coffee Estates",
    "location": "Darjeeling, West Bengal, India",
    "coordinates": {
      "lat": 27.0685,
      "lng": 88.2995
    },
    "pricePerNight": 220,
    "rating": 4.96,
    "reviewCount": 172,
    "maxGuests": 4,
    "bedrooms": 2,
    "bathrooms": 2,
    "heroImage": "/images/stays/darjeeling-glenburn-ridge-estate.jpg",
    "galleryImages": [
      "/images/stays/darjeeling-glenburn-ridge-estate.jpg",
      "/images/stays/kalimpong-pine-orchid-homestead.jpg",
      "/images/stays/netarhat-chotanagpur-pine-lodge.jpg"
    ],
    "shortSummary": "Heritage timber planter's bungalow facing Kanchenjunga above the Rungeet river.",
    "detailedDescription": "Set amidst 1,600 acres of first-flush Darjeeling tea bushes, this storied estate pairs crisp linen suites, clawfoot tubs, and private guided walks down to the Himalayan river valley.",
    "amenities": [
      "Wi-Fi 150 Mbps",
      "Fireplace Hearth",
      "Mountain Terrace",
      "Artisan Breakfast",
      "Private Parking",
      "Tea & Coffee Bar"
    ],
    "highlights": [
      "Direct Kanchenjunga sunrise views from your veranda",
      "First-flush Darjeeling tea factory & tasting tour",
      "Picnic lunches on the pebble banks of the Rungeet"
    ],
    "houseRules": [
      "Check-in with valid government photo ID (Aadhaar/Passport)",
      "Quiet hours after 10:30 PM to preserve local serenity",
      "No smoking indoors; designated garden/terrace areas provided"
    ],
    "checkInOut": {
      "checkIn": "2:00 PM",
      "checkOut": "11:00 AM",
      "cancellation": "Flexible — free cancellation up to 48 hours prior"
    },
    "host": {
      "name": "Arundhati Sen",
      "role": "Estate Host",
      "responseTime": "Within 20 mins",
      "superhost": true
    },
    "suggestedActivities": [
      {
        "title": "Tiger Hill Kanchenjunga Dawn",
        "distance": "35 min drive",
        "duration": "2 hours"
      },
      {
        "title": "Darjeeling Himalayan Toy Train",
        "distance": "25 min drive",
        "duration": "2 hours"
      },
      {
        "title": "Tea Leaf Plucking & Tasting",
        "distance": "On estate",
        "duration": "2 hours"
      }
    ],
    "aiContextTags": [
      "tea-coffee-estates",
      "himalayan",
      "heritage",
      "west-bengal",
      "darjeeling"
    ]
  },
  {
    "id": "stay-37",
    "slug": "kalimpong-pine-orchid-homestead",
    "title": "Kalimpong Pine & Orchid Manor",
    "category": "Alpine",
    "badge": "Forest & Mist",
    "location": "Kalimpong, West Bengal, India",
    "coordinates": {
      "lat": 27.066,
      "lng": 88.4695
    },
    "pricePerNight": 145,
    "rating": 4.89,
    "reviewCount": 88,
    "maxGuests": 4,
    "bedrooms": 2,
    "bathrooms": 2,
    "heroImage": "/images/stays/kalimpong-pine-orchid-homestead.jpg",
    "galleryImages": [
      "/images/stays/kalimpong-pine-orchid-homestead.jpg",
      "/images/stays/netarhat-chotanagpur-pine-lodge.jpg",
      "/images/stays/bastar-chitrakote-falls-eco-lodge.jpg"
    ],
    "shortSummary": "1940s stone-and-teak manor surrounded by Himalayan orchid nurseries and monasteries.",
    "detailedDescription": "Overlooking the Teesta river gorge in tranquil Kalimpong, this charming manor celebrates Lepcha and Tibetan heritage with sun-drenched orchid gardens and artisanal Kalimpong cheese breakfasts.",
    "amenities": [
      "Wi-Fi 150 Mbps",
      "Fireplace Hearth",
      "Mountain Terrace",
      "Artisan Breakfast",
      "Private Parking",
      "Tea & Coffee Bar"
    ],
    "highlights": [
      "Heirloom Himalayan orchid conservatory",
      "10 minutes from Zang Dhok Palri Monastery",
      "Warm wood-paneled library & Teesta valley deck"
    ],
    "houseRules": [
      "Check-in with valid government photo ID (Aadhaar/Passport)",
      "Quiet hours after 10:30 PM to preserve local serenity",
      "No smoking indoors; designated garden/terrace areas provided"
    ],
    "checkInOut": {
      "checkIn": "2:00 PM",
      "checkOut": "11:00 AM",
      "cancellation": "Flexible — free cancellation up to 48 hours prior"
    },
    "host": {
      "name": "Tashi Bhutia",
      "role": "Orchid Curator",
      "responseTime": "Within 20 mins",
      "superhost": true
    },
    "suggestedActivities": [
      {
        "title": "Durpin Monastery & Ridge",
        "distance": "12 min drive",
        "duration": "1.5 hours"
      },
      {
        "title": "Deolo Hill Paragliding View",
        "distance": "18 min drive",
        "duration": "2 hours"
      },
      {
        "title": "Kalimpong Cactus & Orchid Walk",
        "distance": "10 min walk",
        "duration": "1.5 hours"
      }
    ],
    "aiContextTags": [
      "forest-mist",
      "heritage",
      "quiet-workcation",
      "west-bengal",
      "kalimpong"
    ]
  },
  {
    "id": "stay-38",
    "slug": "bodh-gaya-lotus-monastery-retreat",
    "title": "Bodh Gaya Lotus Sanctuary",
    "category": "City",
    "badge": "Wellness",
    "location": "Bodh Gaya, Bihar, India",
    "coordinates": {
      "lat": 24.6961,
      "lng": 84.9869
    },
    "pricePerNight": 135,
    "rating": 4.88,
    "reviewCount": 76,
    "maxGuests": 4,
    "bedrooms": 2,
    "bathrooms": 2,
    "heroImage": "/images/stays/bodh-gaya-lotus-monastery-retreat.jpg",
    "galleryImages": [
      "/images/stays/bodh-gaya-lotus-monastery-retreat.jpg",
      "/images/stays/neermahal-rudrasagar-palace-retreat.jpg",
      "/images/stays/puducherry-white-town-courtyard-house.jpg"
    ],
    "shortSummary": "Quiet earthen meditation retreat 800 meters from the UNESCO Mahabodhi Temple.",
    "detailedDescription": "Built around a serene koi-and-lotus courtyard with lime-plaster domes and quiet cloisters, this contemplative sanctuary offers guided dawn mindfulness walks and wholesome Bihari sattvic cuisine.",
    "amenities": [
      "Wi-Fi 300 Mbps",
      "Heritage Courtyard",
      "Dedicated Workspace",
      "Artisan Breakfast",
      "Air Conditioning",
      "Concierge"
    ],
    "highlights": [
      "8-minute walk to Mahabodhi Temple & Bodhi Tree",
      "Silent lotus courtyard & morning breathwork shala",
      "Curated day excursions to Nalanda & Rajgir"
    ],
    "houseRules": [
      "Check-in with valid government photo ID (Aadhaar/Passport)",
      "Quiet hours after 10:30 PM to preserve local serenity",
      "No smoking indoors; designated garden/terrace areas provided"
    ],
    "checkInOut": {
      "checkIn": "2:00 PM",
      "checkOut": "11:00 AM",
      "cancellation": "Flexible — free cancellation up to 48 hours prior"
    },
    "host": {
      "name": "Anandvardhan Sinha",
      "role": "Contemplative Host",
      "responseTime": "Within 20 mins",
      "superhost": true
    },
    "suggestedActivities": [
      {
        "title": "Mahabodhi Temple Dawn Walk",
        "distance": "8 min walk",
        "duration": "2 hours"
      },
      {
        "title": "Great Buddha Statue & Gardens",
        "distance": "10 min walk",
        "duration": "1.5 hours"
      },
      {
        "title": "Nalanda Ancient University",
        "distance": "1.5 hr drive",
        "duration": "4 hours"
      }
    ],
    "aiContextTags": [
      "wellness",
      "heritage",
      "slow-travel",
      "bihar",
      "bodh-gaya"
    ]
  },
  {
    "id": "stay-39",
    "slug": "netarhat-chotanagpur-pine-lodge",
    "title": "Netarhat Pine Sunrise Lodge",
    "category": "Alpine",
    "badge": "Forest & Mist",
    "location": "Netarhat, Jharkhand, India",
    "coordinates": {
      "lat": 23.471,
      "lng": 84.2673
    },
    "pricePerNight": 120,
    "rating": 4.85,
    "reviewCount": 54,
    "maxGuests": 4,
    "bedrooms": 2,
    "bathrooms": 2,
    "heroImage": "/images/stays/netarhat-chotanagpur-pine-lodge.jpg",
    "galleryImages": [
      "/images/stays/netarhat-chotanagpur-pine-lodge.jpg",
      "/images/stays/bastar-chitrakote-falls-eco-lodge.jpg",
      "/images/stays/gangtok-rumtek-cardamom-chalet.jpg"
    ],
    "shortSummary": "Queen of Chotanagpur's quiet pine-ridge retreat facing Magnolia Sunset Point.",
    "detailedDescription": "Elevated on a forested plateau in western Jharkhand, this timber-and-stone lodge surrounds guests with sal forests, cool plateau breezes, and sweeping sunrise and sunset viewpoints.",
    "amenities": [
      "Wi-Fi 150 Mbps",
      "Fireplace Hearth",
      "Mountain Terrace",
      "Artisan Breakfast",
      "Private Parking",
      "Tea & Coffee Bar"
    ],
    "highlights": [
      "10 minutes from Magnolia Sunset Point",
      "Sal forest & Upper Ghaghri waterfall trails",
      "Traditional Jharkhand dhuska & forest honey breakfasts"
    ],
    "houseRules": [
      "Check-in with valid government photo ID (Aadhaar/Passport)",
      "Quiet hours after 10:30 PM to preserve local serenity",
      "No smoking indoors; designated garden/terrace areas provided"
    ],
    "checkInOut": {
      "checkIn": "2:00 PM",
      "checkOut": "11:00 AM",
      "cancellation": "Flexible — free cancellation up to 48 hours prior"
    },
    "host": {
      "name": "Sandeep Oraon",
      "role": "Plateau Host",
      "responseTime": "Within 20 mins",
      "superhost": true
    },
    "suggestedActivities": [
      {
        "title": "Magnolia Point Sunset",
        "distance": "10 min drive",
        "duration": "1.5 hours"
      },
      {
        "title": "Upper Ghaghri Waterfall",
        "distance": "15 min drive",
        "duration": "1.5 hours"
      },
      {
        "title": "Betla Sal Forest Excursion",
        "distance": "1.5 hr drive",
        "duration": "4 hours"
      }
    ],
    "aiContextTags": [
      "forest-mist",
      "slow-travel",
      "weekend-escape",
      "jharkhand",
      "netarhat"
    ]
  },
  {
    "id": "stay-40",
    "slug": "bastar-chitrakote-falls-eco-lodge",
    "title": "Chitrakote Riverfront Eco Lodge",
    "category": "Alpine",
    "badge": "Forest & Mist",
    "location": "Bastar, Chhattisgarh, India",
    "coordinates": {
      "lat": 19.2067,
      "lng": 81.7007
    },
    "pricePerNight": 130,
    "rating": 4.87,
    "reviewCount": 62,
    "maxGuests": 4,
    "bedrooms": 2,
    "bathrooms": 2,
    "heroImage": "/images/stays/bastar-chitrakote-falls-eco-lodge.jpg",
    "galleryImages": [
      "/images/stays/bastar-chitrakote-falls-eco-lodge.jpg",
      "/images/stays/gangtok-rumtek-cardamom-chalet.jpg",
      "/images/stays/pelling-kanchenjunga-sky-lodge.jpg"
    ],
    "shortSummary": "Bastar-craft timber lodge overlooking India's widest horseshoe waterfall on the Indravati.",
    "detailedDescription": "Facing the thunderous misty arc of Chitrakote Falls, this locally built sanctuary showcases Bastar bell-metal dhokra art, terracotta courtyards, and guided excursions to Kanger Valley's limestone caves.",
    "amenities": [
      "Wi-Fi 150 Mbps",
      "Fireplace Hearth",
      "Mountain Terrace",
      "Artisan Breakfast",
      "Private Parking",
      "Tea & Coffee Bar"
    ],
    "highlights": [
      "Direct view of Chitrakote Waterfall mist",
      "Guided Bastar dhokra & wrought-iron artisan visits",
      "Kanger Valley & Tirathgarh waterfall trails"
    ],
    "houseRules": [
      "Check-in with valid government photo ID (Aadhaar/Passport)",
      "Quiet hours after 10:30 PM to preserve local serenity",
      "No smoking indoors; designated garden/terrace areas provided"
    ],
    "checkInOut": {
      "checkIn": "2:00 PM",
      "checkOut": "11:00 AM",
      "cancellation": "Flexible — free cancellation up to 48 hours prior"
    },
    "host": {
      "name": "Manish Kashyap",
      "role": "Bastar Naturalist",
      "responseTime": "Within 20 mins",
      "superhost": true
    },
    "suggestedActivities": [
      {
        "title": "Chitrakote Falls Boat & Sunset",
        "distance": "5 min walk",
        "duration": "2 hours"
      },
      {
        "title": "Tirathgarh Tiered Waterfalls",
        "distance": "45 min drive",
        "duration": "2.5 hours"
      },
      {
        "title": "Kanger Valley Kutumsar Caves",
        "distance": "50 min drive",
        "duration": "3 hours"
      }
    ],
    "aiContextTags": [
      "forest-mist",
      "cultural",
      "wildlife",
      "chhattisgarh",
      "bastar"
    ]
  },
  {
    "id": "stay-41",
    "slug": "gangtok-rumtek-cardamom-chalet",
    "title": "Rumtek Cardamom Ridge Chalet",
    "category": "Alpine",
    "badge": "Himalayan",
    "location": "Gangtok, Sikkim, India",
    "coordinates": {
      "lat": 27.2889,
      "lng": 88.5612
    },
    "pricePerNight": 175,
    "rating": 4.94,
    "reviewCount": 115,
    "maxGuests": 4,
    "bedrooms": 2,
    "bathrooms": 2,
    "heroImage": "/images/stays/gangtok-rumtek-cardamom-chalet.jpg",
    "galleryImages": [
      "/images/stays/gangtok-rumtek-cardamom-chalet.jpg",
      "/images/stays/pelling-kanchenjunga-sky-lodge.jpg",
      "/images/stays/kaziranga-kohora-wildgrass-pavilion.jpg"
    ],
    "shortSummary": "Sikkimese timber-and-stone villa perched opposite historic Rumtek Monastery.",
    "detailedDescription": "Surrounded by wild cardamom groves and prayer-flag ridges 30 minutes from Gangtok's bustle, this serene chalet offers panoramic monastery views, organic Sikkimese momos, and rhododendron treks.",
    "amenities": [
      "Wi-Fi 150 Mbps",
      "Fireplace Hearth",
      "Mountain Terrace",
      "Artisan Breakfast",
      "Private Parking",
      "Tea & Coffee Bar"
    ],
    "highlights": [
      "Panoramic terrace facing Rumtek Dharma Chakra",
      "Organic Sikkim farm-to-table & millet tongba",
      "Private monastery dawn tour & forest walks"
    ],
    "houseRules": [
      "Check-in with valid government photo ID (Aadhaar/Passport)",
      "Quiet hours after 10:30 PM to preserve local serenity",
      "No smoking indoors; designated garden/terrace areas provided"
    ],
    "checkInOut": {
      "checkIn": "2:00 PM",
      "checkOut": "11:00 AM",
      "cancellation": "Flexible — free cancellation up to 48 hours prior"
    },
    "host": {
      "name": "Pema Lepcha",
      "role": "Sikkimese Host",
      "responseTime": "Within 20 mins",
      "superhost": true
    },
    "suggestedActivities": [
      {
        "title": "Rumtek Monastery Morning Walk",
        "distance": "10 min drive",
        "duration": "2 hours"
      },
      {
        "title": "Tsomgo Glacial Lake",
        "distance": "1.5 hr drive",
        "duration": "4 hours"
      },
      {
        "title": "MG Marg & Namgyal Institute",
        "distance": "30 min drive",
        "duration": "2.5 hours"
      }
    ],
    "aiContextTags": [
      "himalayan",
      "heritage",
      "slow-travel",
      "sikkim",
      "gangtok"
    ]
  },
  {
    "id": "stay-42",
    "slug": "pelling-kanchenjunga-sky-lodge",
    "title": "Pelling Kanchenjunga Sky Lodge",
    "category": "Alpine",
    "badge": "Himalayan",
    "location": "Pelling, Sikkim, India",
    "coordinates": {
      "lat": 27.3037,
      "lng": 88.2392
    },
    "pricePerNight": 190,
    "rating": 4.95,
    "reviewCount": 108,
    "maxGuests": 4,
    "bedrooms": 2,
    "bathrooms": 2,
    "heroImage": "/images/stays/pelling-kanchenjunga-sky-lodge.jpg",
    "galleryImages": [
      "/images/stays/pelling-kanchenjunga-sky-lodge.jpg",
      "/images/stays/kaziranga-kohora-wildgrass-pavilion.jpg",
      "/images/stays/cherrapunji-living-root-eco-lodge.jpg"
    ],
    "shortSummary": "Glass-walled West Sikkim mountain sanctuary with front-row Kanchenjunga views.",
    "detailedDescription": "Located in quiet Upper Pelling near the 17th-century Pemayangtse Monastery, this elevated timber lodge lets guests wake up directly facing the third-highest mountain on Earth.",
    "amenities": [
      "Wi-Fi 150 Mbps",
      "Fireplace Hearth",
      "Mountain Terrace",
      "Artisan Breakfast",
      "Private Parking",
      "Tea & Coffee Bar"
    ],
    "highlights": [
      "Unobstructed Kanchenjunga massif bedroom views",
      "Walk to Pemayangtse & Rabdentse royal ruins",
      "Heated suites with Sikkimese buckwheat hearth"
    ],
    "houseRules": [
      "Check-in with valid government photo ID (Aadhaar/Passport)",
      "Quiet hours after 10:30 PM to preserve local serenity",
      "No smoking indoors; designated garden/terrace areas provided"
    ],
    "checkInOut": {
      "checkIn": "2:00 PM",
      "checkOut": "11:00 AM",
      "cancellation": "Flexible — free cancellation up to 48 hours prior"
    },
    "host": {
      "name": "Sonam Bhutia",
      "role": "Mountain Host",
      "responseTime": "Within 20 mins",
      "superhost": true
    },
    "suggestedActivities": [
      {
        "title": "Pemayangtse Monastery & Skywalk",
        "distance": "10 min drive",
        "duration": "2 hours"
      },
      {
        "title": "Rabdentse Ruins Forest Walk",
        "distance": "12 min drive",
        "duration": "1.5 hours"
      },
      {
        "title": "Khecheopalri Sacred Wishing Lake",
        "distance": "40 min drive",
        "duration": "2.5 hours"
      }
    ],
    "aiContextTags": [
      "himalayan",
      "romantic-sunset",
      "quiet-workcation",
      "sikkim",
      "pelling"
    ]
  },
  {
    "id": "stay-43",
    "slug": "kaziranga-kohora-wildgrass-pavilion",
    "title": "Kaziranga Rhino Grasslands Lodge",
    "category": "Alpine",
    "badge": "Wildlife",
    "location": "Kaziranga, Assam, India",
    "coordinates": {
      "lat": 26.5775,
      "lng": 93.1711
    },
    "pricePerNight": 215,
    "rating": 4.93,
    "reviewCount": 126,
    "maxGuests": 4,
    "bedrooms": 2,
    "bathrooms": 2,
    "heroImage": "/images/stays/kaziranga-kohora-wildgrass-pavilion.jpg",
    "galleryImages": [
      "/images/stays/kaziranga-kohora-wildgrass-pavilion.jpg",
      "/images/stays/cherrapunji-living-root-eco-lodge.jpg",
      "/images/stays/shillong-mawlynnong-pine-cottage.jpg"
    ],
    "shortSummary": "Assamese bamboo-and-ikra pavilion beside Kaziranga's UNESCO elephant-grass plains.",
    "detailedDescription": "Surrounded by betel-nut groves and misty tea gardens on the edge of Kohora range, this lodge pairs handwoven Muga silk accents with private jeep safaris to spot one-horned rhinos.",
    "amenities": [
      "Wi-Fi 150 Mbps",
      "Fireplace Hearth",
      "Mountain Terrace",
      "Artisan Breakfast",
      "Private Parking",
      "Tea & Coffee Bar"
    ],
    "highlights": [
      "Dawn Kohora & Bagori jeep safari concierge",
      "Authentic Assamese thali with Khar & bamboo shoot",
      "Guided tea-garden & Karbi village walks"
    ],
    "houseRules": [
      "Check-in with valid government photo ID (Aadhaar/Passport)",
      "Quiet hours after 10:30 PM to preserve local serenity",
      "No smoking indoors; designated garden/terrace areas provided"
    ],
    "checkInOut": {
      "checkIn": "2:00 PM",
      "checkOut": "11:00 AM",
      "cancellation": "Flexible — free cancellation up to 48 hours prior"
    },
    "host": {
      "name": "Bishal Borah",
      "role": "Conservation Host",
      "responseTime": "Within 20 mins",
      "superhost": true
    },
    "suggestedActivities": [
      {
        "title": "Kaziranga Central Range Safari",
        "distance": "10 min drive",
        "duration": "3.5 hours"
      },
      {
        "title": "Hathikuli Organic Tea Estate",
        "distance": "15 min drive",
        "duration": "1.5 hours"
      },
      {
        "title": "Orchid & Biodiversity Park",
        "distance": "12 min drive",
        "duration": "1.5 hours"
      }
    ],
    "aiContextTags": [
      "wildlife",
      "forest-mist",
      "slow-travel",
      "assam",
      "kaziranga"
    ]
  },
  {
    "id": "stay-44",
    "slug": "majuli-brahmaputra-bamboo-villa",
    "title": "Majuli Brahmaputra Bamboo Villa",
    "category": "Beach",
    "badge": "Backwaters",
    "location": "Majuli, Assam, India",
    "coordinates": {
      "lat": 26.9547,
      "lng": 94.1665
    },
    "pricePerNight": 135,
    "rating": 4.9,
    "reviewCount": 79,
    "maxGuests": 4,
    "bedrooms": 2,
    "bathrooms": 2,
    "heroImage": "/images/stays/majuli-brahmaputra-bamboo-villa.jpg",
    "galleryImages": [
      "/images/stays/majuli-brahmaputra-bamboo-villa.jpg",
      "/images/stays/loktak-phumdi-floating-pavilion.jpg",
      "/images/stays/havelock-radhanagar-lagoon-villa.jpg"
    ],
    "shortSummary": "Elevated chang-ghar stilt sanctuary on the world's largest river island.",
    "detailedDescription": "Handcrafted from golden Assam bamboo on stilts above Brahmaputra floodplains, this serene island retreat connects guests with 500-year-old Vaishnavite satras and traditional mask-making monks.",
    "amenities": [
      "Wi-Fi 200 Mbps",
      "Coastal Deck",
      "Artisan Breakfast",
      "Air Conditioning",
      "Private Parking",
      "Outdoor Rain Shower"
    ],
    "highlights": [
      "Authentic Mising stilt architecture & sunset deck",
      "Guided Samaguri Satra mask-making workshop",
      "Cycling through tranquil river-island villages"
    ],
    "houseRules": [
      "Check-in with valid government photo ID (Aadhaar/Passport)",
      "Quiet hours after 10:30 PM to preserve local serenity",
      "No smoking indoors; designated garden/terrace areas provided"
    ],
    "checkInOut": {
      "checkIn": "2:00 PM",
      "checkOut": "11:00 AM",
      "cancellation": "Flexible — free cancellation up to 48 hours prior"
    },
    "host": {
      "name": "Jitu Kalita",
      "role": "Island Host",
      "responseTime": "Within 20 mins",
      "superhost": true
    },
    "suggestedActivities": [
      {
        "title": "Samaguri Satra Mask Workshop",
        "distance": "15 min cycle",
        "duration": "2 hours"
      },
      {
        "title": "Kamalabari Satra Evening Prayers",
        "distance": "15 min drive",
        "duration": "1.5 hours"
      },
      {
        "title": "Brahmaputra Ferry Sunset",
        "distance": "20 min drive",
        "duration": "1.5 hours"
      }
    ],
    "aiContextTags": [
      "backwaters",
      "cultural",
      "slow-travel",
      "assam",
      "majuli"
    ]
  },
  {
    "id": "stay-45",
    "slug": "cherrapunji-living-root-eco-lodge",
    "title": "Sohra Living-Root Mist Eco Lodge",
    "category": "Alpine",
    "badge": "Forest & Mist",
    "location": "Cherrapunji, Meghalaya, India",
    "coordinates": {
      "lat": 25.2702,
      "lng": 91.7323
    },
    "pricePerNight": 170,
    "rating": 4.95,
    "reviewCount": 138,
    "maxGuests": 4,
    "bedrooms": 2,
    "bathrooms": 2,
    "heroImage": "/images/stays/cherrapunji-living-root-eco-lodge.jpg",
    "galleryImages": [
      "/images/stays/cherrapunji-living-root-eco-lodge.jpg",
      "/images/stays/shillong-mawlynnong-pine-cottage.jpg",
      "/images/stays/tawang-monpa-stone-sanctuary.jpg"
    ],
    "shortSummary": "Canyon-edge Khasi stone lodge above Nongriat's living-root bridges and waterfalls.",
    "detailedDescription": "Perched on the dramatic misty rim of Sohra's limestone gorge, this eco-lodge offers direct trailhead access to double-decker living-root bridges, Nohkalikai Falls, and warm Jadoh suppers.",
    "amenities": [
      "Wi-Fi 150 Mbps",
      "Fireplace Hearth",
      "Mountain Terrace",
      "Artisan Breakfast",
      "Private Parking",
      "Tea & Coffee Bar"
    ],
    "highlights": [
      "Guided dawn trek to Double-Decker Living Root Bridge",
      "Canyon-rim cloud balcony above roaring waterfalls",
      "Local Khasi acoustic evenings by the hearth"
    ],
    "houseRules": [
      "Check-in with valid government photo ID (Aadhaar/Passport)",
      "Quiet hours after 10:30 PM to preserve local serenity",
      "No smoking indoors; designated garden/terrace areas provided"
    ],
    "checkInOut": {
      "checkIn": "2:00 PM",
      "checkOut": "11:00 AM",
      "cancellation": "Flexible — free cancellation up to 48 hours prior"
    },
    "host": {
      "name": "Ibansara Khongwir",
      "role": "Khasi Guide",
      "responseTime": "Within 20 mins",
      "superhost": true
    },
    "suggestedActivities": [
      {
        "title": "Nongriat Living Root Bridge Trek",
        "distance": "20 min drive",
        "duration": "4.5 hours"
      },
      {
        "title": "Nohkalikai Waterfall Rim",
        "distance": "15 min drive",
        "duration": "1.5 hours"
      },
      {
        "title": "Mawsmai & Arwah Caves",
        "distance": "15 min drive",
        "duration": "2 hours"
      }
    ],
    "aiContextTags": [
      "forest-mist",
      "himalayan",
      "slow-travel",
      "meghalaya",
      "cherrapunji"
    ]
  },
  {
    "id": "stay-46",
    "slug": "shillong-mawlynnong-pine-cottage",
    "title": "Shillong Pine & Mawlynnong Cottage",
    "category": "Alpine",
    "badge": "Forest & Mist",
    "location": "Shillong, Meghalaya, India",
    "coordinates": {
      "lat": 25.5788,
      "lng": 91.8933
    },
    "pricePerNight": 160,
    "rating": 4.92,
    "reviewCount": 111,
    "maxGuests": 4,
    "bedrooms": 2,
    "bathrooms": 2,
    "heroImage": "/images/stays/shillong-mawlynnong-pine-cottage.jpg",
    "galleryImages": [
      "/images/stays/shillong-mawlynnong-pine-cottage.jpg",
      "/images/stays/tawang-monpa-stone-sanctuary.jpg",
      "/images/stays/ziro-apatani-bamboo-homestead.jpg"
    ],
    "shortSummary": "1950s Assam-type timber cottage tucked among Shillong's misty Khasi pine hills.",
    "detailedDescription": "Featuring sloped tin roofs, wooden floorboards, and a blooming azalea garden, this warm Shillong retreat pairs Scotland-of-the-East charm with easy day drives to Dawki's crystal Umngot river.",
    "amenities": [
      "Wi-Fi 150 Mbps",
      "Fireplace Hearth",
      "Mountain Terrace",
      "Artisan Breakfast",
      "Private Parking",
      "Tea & Coffee Bar"
    ],
    "highlights": [
      "Classic Assam-type timber & fireplace architecture",
      "Private day trip to crystal-clear Dawki & Mawlynnong",
      "Curated Shillong indie vinyl & cafe trail"
    ],
    "houseRules": [
      "Check-in with valid government photo ID (Aadhaar/Passport)",
      "Quiet hours after 10:30 PM to preserve local serenity",
      "No smoking indoors; designated garden/terrace areas provided"
    ],
    "checkInOut": {
      "checkIn": "2:00 PM",
      "checkOut": "11:00 AM",
      "cancellation": "Flexible — free cancellation up to 48 hours prior"
    },
    "host": {
      "name": "Banshan Lyngdoh",
      "role": "Music & Host",
      "responseTime": "Within 20 mins",
      "superhost": true
    },
    "suggestedActivities": [
      {
        "title": "Umiam Lake Dawn Kayaking",
        "distance": "25 min drive",
        "duration": "2 hours"
      },
      {
        "title": "Mawlynnong & Dawki River",
        "distance": "2 hr drive",
        "duration": "5 hours"
      },
      {
        "title": "Laitlum Grand Canyon Ridge",
        "distance": "40 min drive",
        "duration": "2.5 hours"
      }
    ],
    "aiContextTags": [
      "forest-mist",
      "heritage",
      "quiet-workcation",
      "meghalaya",
      "shillong"
    ]
  },
  {
    "id": "stay-47",
    "slug": "tawang-monpa-stone-sanctuary",
    "title": "Tawang Monpa Stone Sanctuary",
    "category": "Alpine",
    "badge": "Himalayan",
    "location": "Tawang, Arunachal Pradesh, India",
    "coordinates": {
      "lat": 27.5861,
      "lng": 91.8594
    },
    "pricePerNight": 185,
    "rating": 4.94,
    "reviewCount": 83,
    "maxGuests": 4,
    "bedrooms": 2,
    "bathrooms": 2,
    "heroImage": "/images/stays/tawang-monpa-stone-sanctuary.jpg",
    "galleryImages": [
      "/images/stays/tawang-monpa-stone-sanctuary.jpg",
      "/images/stays/ziro-apatani-bamboo-homestead.jpg",
      "/images/stays/kohima-khonoma-green-ridge-lodge.jpg"
    ],
    "shortSummary": "High-altitude Monpa stone-and-pine lodge overlooking Tawang's 400-year-old monastery.",
    "detailedDescription": "Built with hand-stacked Himalayan stone and carved Buddhist timber eaves at 10,000 feet, this warm sanctuary offers wood-heated suites, butter-tea service, and Sela Pass alpine lake excursions.",
    "amenities": [
      "Wi-Fi 150 Mbps",
      "Fireplace Hearth",
      "Mountain Terrace",
      "Artisan Breakfast",
      "Private Parking",
      "Tea & Coffee Bar"
    ],
    "highlights": [
      "Direct sunrise view of Tawang Monastery",
      "Heated timber interiors & traditional Monpa hearth",
      "Guided Sangetsar & Bum La high-pass permits"
    ],
    "houseRules": [
      "Check-in with valid government photo ID (Aadhaar/Passport)",
      "Quiet hours after 10:30 PM to preserve local serenity",
      "No smoking indoors; designated garden/terrace areas provided"
    ],
    "checkInOut": {
      "checkIn": "2:00 PM",
      "checkOut": "11:00 AM",
      "cancellation": "Flexible — free cancellation up to 48 hours prior"
    },
    "host": {
      "name": "Dorjee Khandu",
      "role": "Monpa Host",
      "responseTime": "Within 20 mins",
      "superhost": true
    },
    "suggestedActivities": [
      {
        "title": "Tawang Monastery Dawn Prayers",
        "distance": "10 min drive",
        "duration": "2 hours"
      },
      {
        "title": "Nuranang Jung Waterfall",
        "distance": "45 min drive",
        "duration": "2 hours"
      },
      {
        "title": "Sangetsar Madhuri Lake",
        "distance": "1.5 hr drive",
        "duration": "3.5 hours"
      }
    ],
    "aiContextTags": [
      "himalayan",
      "heritage",
      "slow-travel",
      "arunachal-pradesh",
      "tawang"
    ]
  },
  {
    "id": "stay-48",
    "slug": "ziro-apatani-bamboo-homestead",
    "title": "Ziro Apatani Pine & Paddy Homestead",
    "category": "Alpine",
    "badge": "Forest & Mist",
    "location": "Ziro Valley, Arunachal Pradesh, India",
    "coordinates": {
      "lat": 27.5449,
      "lng": 93.8197
    },
    "pricePerNight": 145,
    "rating": 4.91,
    "reviewCount": 69,
    "maxGuests": 4,
    "bedrooms": 2,
    "bathrooms": 2,
    "heroImage": "/images/stays/ziro-apatani-bamboo-homestead.jpg",
    "galleryImages": [
      "/images/stays/ziro-apatani-bamboo-homestead.jpg",
      "/images/stays/kohima-khonoma-green-ridge-lodge.jpg",
      "/images/stays/aizawl-reiek-cloud-ridge-villa.jpg"
    ],
    "shortSummary": "Apatani-crafted pine and bamboo villa overlooking Ziro's terraced paddy-fish fields.",
    "detailedDescription": "Set in a mist-draped valley framed by blue pine hills, this eco-homestead immerses guests in Apatani bamboo craftsmanship, organic paddy-cum-pisciculture walks, and tranquil valley biking.",
    "amenities": [
      "Wi-Fi 150 Mbps",
      "Fireplace Hearth",
      "Mountain Terrace",
      "Artisan Breakfast",
      "Private Parking",
      "Tea & Coffee Bar"
    ],
    "highlights": [
      "Panoramic balcony over terraced Apatani rice fields",
      "Guided Talley Valley wildlife & bamboo grove walks",
      "Authentic smoked-herb Apatani dinners"
    ],
    "houseRules": [
      "Check-in with valid government photo ID (Aadhaar/Passport)",
      "Quiet hours after 10:30 PM to preserve local serenity",
      "No smoking indoors; designated garden/terrace areas provided"
    ],
    "checkInOut": {
      "checkIn": "2:00 PM",
      "checkOut": "11:00 AM",
      "cancellation": "Flexible — free cancellation up to 48 hours prior"
    },
    "host": {
      "name": "Tage Rita",
      "role": "Valley Curator",
      "responseTime": "Within 20 mins",
      "superhost": true
    },
    "suggestedActivities": [
      {
        "title": "Hong Village Apatani Walk",
        "distance": "10 min cycle",
        "duration": "2 hours"
      },
      {
        "title": "Meghna Cave Temple & Ridge",
        "distance": "20 min drive",
        "duration": "1.5 hours"
      },
      {
        "title": "Talley Valley Pine Trek",
        "distance": "45 min drive",
        "duration": "3.5 hours"
      }
    ],
    "aiContextTags": [
      "forest-mist",
      "cultural",
      "slow-travel",
      "arunachal-pradesh",
      "ziro"
    ]
  },
  {
    "id": "stay-49",
    "slug": "kohima-khonoma-green-ridge-lodge",
    "title": "Khonoma Terraced Village Lodge",
    "category": "Alpine",
    "badge": "Forest & Mist",
    "location": "Kohima, Nagaland, India",
    "coordinates": {
      "lat": 25.6524,
      "lng": 94.0209
    },
    "pricePerNight": 150,
    "rating": 4.92,
    "reviewCount": 64,
    "maxGuests": 4,
    "bedrooms": 2,
    "bathrooms": 2,
    "heroImage": "/images/stays/kohima-khonoma-green-ridge-lodge.jpg",
    "galleryImages": [
      "/images/stays/kohima-khonoma-green-ridge-lodge.jpg",
      "/images/stays/aizawl-reiek-cloud-ridge-villa.jpg",
      "/images/stays/manali-deodar-glass-chalet.jpg"
    ],
    "shortSummary": "Angami stone-and-alder lodge overlooking Asia's first green conservation village.",
    "detailedDescription": "Nestled amid alder-shaded terraced fields in historic Khonoma near Kohima, this warm community-rooted lodge offers Dzukou Valley trek logistics, traditional Naga weaving, and wood-fired suppers.",
    "amenities": [
      "Wi-Fi 150 Mbps",
      "Fireplace Hearth",
      "Mountain Terrace",
      "Artisan Breakfast",
      "Private Parking",
      "Tea & Coffee Bar"
    ],
    "highlights": [
      "Gateway to Dzukou Valley bamboo-lily treks",
      "Guided Khonoma fort & terrace conservation walk",
      "Authentic Naga bamboo-shoot & smoked tea"
    ],
    "houseRules": [
      "Check-in with valid government photo ID (Aadhaar/Passport)",
      "Quiet hours after 10:30 PM to preserve local serenity",
      "No smoking indoors; designated garden/terrace areas provided"
    ],
    "checkInOut": {
      "checkIn": "2:00 PM",
      "checkOut": "11:00 AM",
      "cancellation": "Flexible — free cancellation up to 48 hours prior"
    },
    "host": {
      "name": "Kevichusa Angami",
      "role": "Village Host",
      "responseTime": "Within 20 mins",
      "superhost": true
    },
    "suggestedActivities": [
      {
        "title": "Khonoma Terraced Village Walk",
        "distance": "5 min walk",
        "duration": "2 hours"
      },
      {
        "title": "Dzukou Valley Ridge Trek",
        "distance": "45 min drive",
        "duration": "6 hours"
      },
      {
        "title": "Kohima War Cemetery",
        "distance": "40 min drive",
        "duration": "1.5 hours"
      }
    ],
    "aiContextTags": [
      "forest-mist",
      "cultural",
      "himalayan",
      "nagaland",
      "kohima"
    ]
  },
  {
    "id": "stay-50",
    "slug": "loktak-phumdi-floating-pavilion",
    "title": "Loktak Floating Lake Pavilion",
    "category": "Beach",
    "badge": "Backwaters",
    "location": "Loktak Lake, Manipur, India",
    "coordinates": {
      "lat": 24.5529,
      "lng": 93.8147
    },
    "pricePerNight": 140,
    "rating": 4.89,
    "reviewCount": 57,
    "maxGuests": 4,
    "bedrooms": 2,
    "bathrooms": 2,
    "heroImage": "/images/stays/loktak-phumdi-floating-pavilion.jpg",
    "galleryImages": [
      "/images/stays/loktak-phumdi-floating-pavilion.jpg",
      "/images/stays/havelock-radhanagar-lagoon-villa.jpg",
      "/images/stays/neil-island-laxmanpur-reef-house.jpg"
    ],
    "shortSummary": "Serene bamboo lakeside pavilion facing Loktak's floating phumdi islands and Keibul Lamjao.",
    "detailedDescription": "Overlooking Northeast India's largest freshwater lake, this quiet sanctuary launches dawn dugout-canoe excursions around floating fisherman huts and the habitat of the rare Sangai brow-antlered deer.",
    "amenities": [
      "Wi-Fi 200 Mbps",
      "Coastal Deck",
      "Artisan Breakfast",
      "Air Conditioning",
      "Private Parking",
      "Outdoor Rain Shower"
    ],
    "highlights": [
      "Dawn boat ride to Keibul Lamjao floating park",
      "Lakeside deck overlooking circular phumdi rings",
      "Traditional Manipuri black-rice chak-hao desserts"
    ],
    "houseRules": [
      "Check-in with valid government photo ID (Aadhaar/Passport)",
      "Quiet hours after 10:30 PM to preserve local serenity",
      "No smoking indoors; designated garden/terrace areas provided"
    ],
    "checkInOut": {
      "checkIn": "2:00 PM",
      "checkOut": "11:00 AM",
      "cancellation": "Flexible — free cancellation up to 48 hours prior"
    },
    "host": {
      "name": "Tomba Meitei",
      "role": "Lake Naturalist",
      "responseTime": "Within 20 mins",
      "superhost": true
    },
    "suggestedActivities": [
      {
        "title": "Keibul Lamjao Sangai Safari",
        "distance": "15 min boat",
        "duration": "2.5 hours"
      },
      {
        "title": "Sendra Island Sunset View",
        "distance": "10 min drive",
        "duration": "1.5 hours"
      },
      {
        "title": "Ima Keithel Women's Market",
        "distance": "1 hr drive",
        "duration": "2 hours"
      }
    ],
    "aiContextTags": [
      "backwaters",
      "wildlife",
      "slow-travel",
      "manipur",
      "loktak"
    ]
  },
  {
    "id": "stay-51",
    "slug": "aizawl-reiek-cloud-ridge-villa",
    "title": "Reiek Cloud Ridge Timber Villa",
    "category": "Alpine",
    "badge": "Forest & Mist",
    "location": "Aizawl, Mizoram, India",
    "coordinates": {
      "lat": 23.6889,
      "lng": 92.6033
    },
    "pricePerNight": 135,
    "rating": 4.88,
    "reviewCount": 49,
    "maxGuests": 4,
    "bedrooms": 2,
    "bathrooms": 2,
    "heroImage": "/images/stays/aizawl-reiek-cloud-ridge-villa.jpg",
    "galleryImages": [
      "/images/stays/aizawl-reiek-cloud-ridge-villa.jpg",
      "/images/stays/manali-deodar-glass-chalet.jpg",
      "/images/stays/shimla-mashobra-cedar-manor.jpg"
    ],
    "shortSummary": "Cloud-level Mizo timber sanctuary perched along Reiek Tlang's limestone cliffs.",
    "detailedDescription": "An hour from Aizawl across winding bamboo valleys, this airy cliffside retreat frames rolling green Mizoram ridges, Mizo handloom heritage, and peaceful horizon sunsets above the clouds.",
    "amenities": [
      "Wi-Fi 150 Mbps",
      "Fireplace Hearth",
      "Mountain Terrace",
      "Artisan Breakfast",
      "Private Parking",
      "Tea & Coffee Bar"
    ],
    "highlights": [
      "Cliffside deck facing Reiek Tlang cloud sea",
      "Guided Reiek Heritage Village & bamboo trails",
      "Fresh Mizo bai & hilltop Arabica filter coffee"
    ],
    "houseRules": [
      "Check-in with valid government photo ID (Aadhaar/Passport)",
      "Quiet hours after 10:30 PM to preserve local serenity",
      "No smoking indoors; designated garden/terrace areas provided"
    ],
    "checkInOut": {
      "checkIn": "2:00 PM",
      "checkOut": "11:00 AM",
      "cancellation": "Flexible — free cancellation up to 48 hours prior"
    },
    "host": {
      "name": "Lalremruata Sailo",
      "role": "Hill Host",
      "responseTime": "Within 20 mins",
      "superhost": true
    },
    "suggestedActivities": [
      {
        "title": "Reiek Peak Cliff Hike",
        "distance": "10 min walk",
        "duration": "2 hours"
      },
      {
        "title": "Aizawl Solomon's Temple",
        "distance": "45 min drive",
        "duration": "1.5 hours"
      },
      {
        "title": "Durtlang Hills Panoramic Drive",
        "distance": "50 min drive",
        "duration": "2 hours"
      }
    ],
    "aiContextTags": [
      "forest-mist",
      "slow-travel",
      "himalayan",
      "mizoram",
      "aizawl"
    ]
  },
  {
    "id": "stay-52",
    "slug": "neermahal-rudrasagar-palace-retreat",
    "title": "Rudrasagar Lake Heritage Retreat",
    "category": "City",
    "badge": "Heritage",
    "location": "Agartala, Tripura, India",
    "coordinates": {
      "lat": 23.4956,
      "lng": 91.3075
    },
    "pricePerNight": 130,
    "rating": 4.86,
    "reviewCount": 52,
    "maxGuests": 4,
    "bedrooms": 2,
    "bathrooms": 2,
    "heroImage": "/images/stays/neermahal-rudrasagar-palace-retreat.jpg",
    "galleryImages": [
      "/images/stays/neermahal-rudrasagar-palace-retreat.jpg",
      "/images/stays/puducherry-white-town-courtyard-house.jpg",
      "/images/stays/srinagar-dal-cedar-houseboat.jpg"
    ],
    "shortSummary": "Lakeside courtyard retreat facing the white-and-coral Neermahal Water Palace.",
    "detailedDescription": "Set on the quiet shores of Rudrasagar Lake south of Agartala, this bamboo-and-brick sanctuary pairs dawn boat rides to the Manikya dynasty's floating palace with Tripuri cane crafts.",
    "amenities": [
      "Wi-Fi 300 Mbps",
      "Heritage Courtyard",
      "Dedicated Workspace",
      "Artisan Breakfast",
      "Air Conditioning",
      "Concierge"
    ],
    "highlights": [
      "Direct sunrise view of Neermahal Water Palace",
      "Evening light-and-boat excursion on Rudrasagar",
      "Curated day trip to Ujjayanta Palace & Unakoti"
    ],
    "houseRules": [
      "Check-in with valid government photo ID (Aadhaar/Passport)",
      "Quiet hours after 10:30 PM to preserve local serenity",
      "No smoking indoors; designated garden/terrace areas provided"
    ],
    "checkInOut": {
      "checkIn": "2:00 PM",
      "checkOut": "11:00 AM",
      "cancellation": "Flexible — free cancellation up to 48 hours prior"
    },
    "host": {
      "name": "Debashis Debbarma",
      "role": "Heritage Host",
      "responseTime": "Within 20 mins",
      "superhost": true
    },
    "suggestedActivities": [
      {
        "title": "Neermahal Water Palace Boat",
        "distance": "5 min jetty",
        "duration": "2 hours"
      },
      {
        "title": "Ujjayanta Palace Museum",
        "distance": "1 hr drive",
        "duration": "2 hours"
      },
      {
        "title": "Sepahijala Clouded Leopard Park",
        "distance": "40 min drive",
        "duration": "2.5 hours"
      }
    ],
    "aiContextTags": [
      "heritage",
      "backwaters",
      "cultural",
      "tripura",
      "agartala"
    ]
  },
  {
    "id": "stay-53",
    "slug": "havelock-radhanagar-lagoon-villa",
    "title": "Radhanagar Coral Lagoon Villa",
    "category": "Beach",
    "badge": "Coastal",
    "location": "Havelock Island, Andaman & Nicobar Islands, India",
    "coordinates": {
      "lat": 11.9845,
      "lng": 92.9516
    },
    "pricePerNight": 270,
    "rating": 4.97,
    "reviewCount": 168,
    "maxGuests": 4,
    "bedrooms": 2,
    "bathrooms": 2,
    "heroImage": "/images/stays/havelock-radhanagar-lagoon-villa.jpg",
    "galleryImages": [
      "/images/stays/havelock-radhanagar-lagoon-villa.jpg",
      "/images/stays/neil-island-laxmanpur-reef-house.jpg",
      "/images/stays/auroville-earthen-banyan-pavilion.jpg"
    ],
    "shortSummary": "Padauk-timber rainforest villa steps from Radhanagar's white-sand turquoise bay.",
    "detailedDescription": "Set where ancient Andaman rainforest meets powdery coral sands on Swaraj Dweep, this private timber villa offers guided bioluminescent night kayaking, reef snorkeling, and starlit beach dinners.",
    "amenities": [
      "Wi-Fi 200 Mbps",
      "Coastal Deck",
      "Artisan Breakfast",
      "Air Conditioning",
      "Private Parking",
      "Outdoor Rain Shower"
    ],
    "highlights": [
      "3-minute forest path to Radhanagar Beach",
      "Bioluminescent mangrove night kayak tours",
      "PADI reef diving & Elephant Beach boat charters"
    ],
    "houseRules": [
      "Check-in with valid government photo ID (Aadhaar/Passport)",
      "Quiet hours after 10:30 PM to preserve local serenity",
      "No smoking indoors; designated garden/terrace areas provided"
    ],
    "checkInOut": {
      "checkIn": "2:00 PM",
      "checkOut": "11:00 AM",
      "cancellation": "Flexible — free cancellation up to 48 hours prior"
    },
    "host": {
      "name": "Vikramaditya Sen",
      "role": "Island Dive Host",
      "responseTime": "Within 20 mins",
      "superhost": true
    },
    "suggestedActivities": [
      {
        "title": "Radhanagar Beach Sunset Swim",
        "distance": "3 min walk",
        "duration": "2 hours"
      },
      {
        "title": "Elephant Beach Coral Snorkel",
        "distance": "20 min boat",
        "duration": "3 hours"
      },
      {
        "title": "Mangrove Bioluminescence Kayak",
        "distance": "15 min drive",
        "duration": "2 hours"
      }
    ],
    "aiContextTags": [
      "coastal",
      "romantic-sunset",
      "wellness",
      "andaman",
      "havelock"
    ]
  },
  {
    "id": "stay-54",
    "slug": "neil-island-laxmanpur-reef-house",
    "title": "Laxmanpur Natural Bridge Reef House",
    "category": "Beach",
    "badge": "Coastal",
    "location": "Neil Island, Andaman & Nicobar Islands, India",
    "coordinates": {
      "lat": 11.8396,
      "lng": 93.0332
    },
    "pricePerNight": 215,
    "rating": 4.94,
    "reviewCount": 91,
    "maxGuests": 4,
    "bedrooms": 2,
    "bathrooms": 2,
    "heroImage": "/images/stays/neil-island-laxmanpur-reef-house.jpg",
    "galleryImages": [
      "/images/stays/neil-island-laxmanpur-reef-house.jpg",
      "/images/stays/auroville-earthen-banyan-pavilion.jpg",
      "/images/stays/alibaug-mandwa-coconut-villa.jpg"
    ],
    "shortSummary": "Slow-island beachfront bungalow beside Shaheed Dweep's coral tide pools.",
    "detailedDescription": "Embracing Neil Island's unhurried bicycle pace, this breezy beachfront bungalow sits beside crystalline tide pools, Howrah Bridge coral formations, and peaceful sunrise shores at Sitapur.",
    "amenities": [
      "Wi-Fi 200 Mbps",
      "Coastal Deck",
      "Artisan Breakfast",
      "Air Conditioning",
      "Private Parking",
      "Outdoor Rain Shower"
    ],
    "highlights": [
      "Guided low-tide coral & sea-anemone reef walks",
      "Complimentary island bicycles for village lanes",
      "Fresh island grill & coconut-water hammocks"
    ],
    "houseRules": [
      "Check-in with valid government photo ID (Aadhaar/Passport)",
      "Quiet hours after 10:30 PM to preserve local serenity",
      "No smoking indoors; designated garden/terrace areas provided"
    ],
    "checkInOut": {
      "checkIn": "2:00 PM",
      "checkOut": "11:00 AM",
      "cancellation": "Flexible — free cancellation up to 48 hours prior"
    },
    "host": {
      "name": "Meenakshi Rao",
      "role": "Island Host",
      "responseTime": "Within 20 mins",
      "superhost": true
    },
    "suggestedActivities": [
      {
        "title": "Natural Bridge Tide-Pool Walk",
        "distance": "10 min cycle",
        "duration": "1.5 hours"
      },
      {
        "title": "Sitapur Sunrise Bay",
        "distance": "12 min cycle",
        "duration": "1.5 hours"
      },
      {
        "title": "Bharatpur Reef Glass-Bottom Boat",
        "distance": "10 min cycle",
        "duration": "2 hours"
      }
    ],
    "aiContextTags": [
      "coastal",
      "slow-travel",
      "romantic-sunset",
      "andaman",
      "neil-island"
    ]
  },
  {
    "id": "stay-55",
    "slug": "puducherry-white-town-courtyard-house",
    "title": "White Town French Courtyard House",
    "category": "City",
    "badge": "Heritage",
    "location": "Puducherry, Puducherry, India",
    "coordinates": {
      "lat": 11.9338,
      "lng": 79.8355
    },
    "pricePerNight": 195,
    "rating": 4.95,
    "reviewCount": 184,
    "maxGuests": 4,
    "bedrooms": 2,
    "bathrooms": 2,
    "heroImage": "/images/stays/puducherry-white-town-courtyard-house.jpg",
    "galleryImages": [
      "/images/stays/puducherry-white-town-courtyard-house.jpg",
      "/images/stays/srinagar-dal-cedar-houseboat.jpg",
      "/images/stays/amritsar-verandah-heritage-haveli.jpg"
    ],
    "shortSummary": "Ochre-walled Franco-Tamil mansion with high louvers and a frangipani courtyard.",
    "detailedDescription": "Located on a quiet boulevard two blocks from Promenade Beach, this restored colonial residence blends chettinad athangudi tiles, French shuttered verandas, and flaky croissants every morning.",
    "amenities": [
      "Wi-Fi 300 Mbps",
      "Heritage Courtyard",
      "Dedicated Workspace",
      "Artisan Breakfast",
      "Air Conditioning",
      "Concierge"
    ],
    "highlights": [
      "2-minute stroll to Rock Beach sunrise promenade",
      "Athangudi floor tiles & private plunge courtyard",
      "Bicycles included for White Town & Tamil Quarter"
    ],
    "houseRules": [
      "Check-in with valid government photo ID (Aadhaar/Passport)",
      "Quiet hours after 10:30 PM to preserve local serenity",
      "No smoking indoors; designated garden/terrace areas provided"
    ],
    "checkInOut": {
      "checkIn": "2:00 PM",
      "checkOut": "11:00 AM",
      "cancellation": "Flexible — free cancellation up to 48 hours prior"
    },
    "host": {
      "name": "Claire Ramanathan",
      "role": "Franco-Tamil Host",
      "responseTime": "Within 20 mins",
      "superhost": true
    },
    "suggestedActivities": [
      {
        "title": "Promenade Beach Dawn Walk",
        "distance": "4 min walk",
        "duration": "1.5 hours"
      },
      {
        "title": "Sri Aurobindo Ashram & Cafes",
        "distance": "5 min walk",
        "duration": "2 hours"
      },
      {
        "title": "Heritage Franco-Tamil Cycle Tour",
        "distance": "On property",
        "duration": "2 hours"
      }
    ],
    "aiContextTags": [
      "heritage",
      "coastal",
      "quiet-workcation",
      "puducherry",
      "white-town"
    ]
  },
  {
    "id": "stay-56",
    "slug": "auroville-earthen-banyan-pavilion",
    "title": "Auroville Earthen Banyan Pavilion",
    "category": "Beach",
    "badge": "Wellness",
    "location": "Auroville, Puducherry, India",
    "coordinates": {
      "lat": 12.0069,
      "lng": 79.8106
    },
    "pricePerNight": 175,
    "rating": 4.93,
    "reviewCount": 127,
    "maxGuests": 4,
    "bedrooms": 2,
    "bathrooms": 2,
    "heroImage": "/images/stays/auroville-earthen-banyan-pavilion.jpg",
    "galleryImages": [
      "/images/stays/auroville-earthen-banyan-pavilion.jpg",
      "/images/stays/alibaug-mandwa-coconut-villa.jpg",
      "/images/stays/assagao-portuguese-laterite-house.jpg"
    ],
    "shortSummary": "Compressed-earth architectural sanctuary nestled in Auroville's tropical forest belt.",
    "detailedDescription": "Crafted by Auroville Earth Institute artisans with vaulted Nubian brick domes and lime-plaster cool walls, this peaceful pavilion offers pottery workshops, Matrimandir quietude, and farm-fresh vegan cuisine.",
    "amenities": [
      "Wi-Fi 200 Mbps",
      "Coastal Deck",
      "Artisan Breakfast",
      "Air Conditioning",
      "Private Parking",
      "Outdoor Rain Shower"
    ],
    "highlights": [
      "Passive-cooled vaulted earth architecture",
      "Organic Auroville bakery & forest-farm breakfasts",
      "Guided Matrimandir viewing & ceramic studio access"
    ],
    "houseRules": [
      "Check-in with valid government photo ID (Aadhaar/Passport)",
      "Quiet hours after 10:30 PM to preserve local serenity",
      "No smoking indoors; designated garden/terrace areas provided"
    ],
    "checkInOut": {
      "checkIn": "2:00 PM",
      "checkOut": "11:00 AM",
      "cancellation": "Flexible — free cancellation up to 48 hours prior"
    },
    "host": {
      "name": "Maya Krishnan",
      "role": "Earth Architect",
      "responseTime": "Within 20 mins",
      "superhost": true
    },
    "suggestedActivities": [
      {
        "title": "Matrimandir Viewing & Gardens",
        "distance": "10 min cycle",
        "duration": "2 hours"
      },
      {
        "title": "Auroville Pottery & Bamboo Studio",
        "distance": "8 min cycle",
        "duration": "2 hours"
      },
      {
        "title": "Serenity Beach Dawn Surf",
        "distance": "15 min drive",
        "duration": "2 hours"
      }
    ],
    "aiContextTags": [
      "wellness",
      "slow-travel",
      "quiet-workcation",
      "puducherry",
      "auroville"
    ]
  }
];

export function getStayBySlug(slug: string): StayListing | undefined {
  return STAY_LISTINGS.find((stay) => stay.slug === slug);
}

export function getStaysByCategory(category: "All" | StayCategory): StayListing[] {
  if (category === "All") return STAY_LISTINGS;
  return STAY_LISTINGS.filter((stay) => stay.category === category);
}
