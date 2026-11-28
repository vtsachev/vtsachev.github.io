#!/usr/bin/env python3
"""Fetch a main photo and key stats for every capital city in the game.

For each capital in games/_content/capitals/*.json this script
  1. resolves the English Wikipedia article (TITLES below),
  2. reads the infobox (wikitext via the MediaWiki API) for the skyline image
     and Founded / Area / Population / Elevation / Rank (Wikidata as fallback),
  3. looks up license + author on Commons (imageinfo extmetadata), accepting
     only free licenses,
  4. downloads a ~1100 px thumbnail, centre-crops it to 16:10, resizes to 960x600 and saves AVIF + WebP,
  5. writes games/_content/capitals/city_media.json.

Requires Python 3 and Pillow.  Re-runnable: every API response and download is
cached under CACHE_DIR, so a second run does almost no network work.

    python3 fetch_city_media.py            # full run

Hand curation lives in the dictionaries near the top (TITLES, IMAGE_OVERRIDE,
IMAGE_ALT, STAT_OVERRIDE) so a rebuild reproduces the reviewed result.
"""
import hashlib
import html
import io
import json
import math
import os
import re
import sys
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
GAMES = os.path.dirname(HERE)
CAP_DIR = os.path.join(GAMES, "_content", "capitals")
IMG_DIR = os.path.join(GAMES, "assets", "images")
OUT_JSON = os.path.join(CAP_DIR, "city_media.json")
CACHE_DIR = ("/private/tmp/claude-501/-Users-ventsi--claude-spares-spare-y5Nv4P/"
             "a44935b5-7028-4ca1-9765-d014937602ab/scratchpad/work/citymedia")
UA = "FamilyGuessingGamesBuild/1.0 (static site build script)"
API = "https://en.wikipedia.org/w/api.php"
WD_API = "https://www.wikidata.org/w/api.php"
API_SLEEP = 1.0
IMG_SLEEP = 1.2
MAX_SIDE = 1100          # width requested from Commons for the cached source download
BOX_W, BOX_H = 960, 600  # 16:10, 2x the ~490 css px photo box; the page shows a centre crop (object-fit: cover)
AVIF_CAP = 70 * 1024
WEBP_CAP = 90 * 1024
AVIF_QUALITIES = (40, 36, 32, 28, 24, 20, 16, 12)   # first one that fits AVIF_CAP wins (Pillow 11.3+ built-in AVIF)
WEBP_QUALITIES = (60, 55, 50, 45, 40, 35, 30, 25, 20, 15, 10)  # method=6; first one that fits WEBP_CAP wins

FILES = ["us1", "us2", "world_africa1", "world_africa2", "world_asia",
         "world_europe", "world_americas_oceania"]

# --------------------------------------------------------------------------
# Article titles (place -> English Wikipedia title of the capital city)
# --------------------------------------------------------------------------
US_TITLES = {
    "Alabama": "Montgomery, Alabama", "Alaska": "Juneau, Alaska", "Arizona": "Phoenix, Arizona",
    "Arkansas": "Little Rock, Arkansas", "California": "Sacramento, California", "Colorado": "Denver",
    "Connecticut": "Hartford, Connecticut", "Delaware": "Dover, Delaware", "Florida": "Tallahassee, Florida",
    "Georgia": "Atlanta", "Hawaii": "Honolulu", "Idaho": "Boise, Idaho", "Illinois": "Springfield, Illinois",
    "Indiana": "Indianapolis", "Iowa": "Des Moines, Iowa", "Kansas": "Topeka, Kansas",
    "Kentucky": "Frankfort, Kentucky", "Louisiana": "Baton Rouge, Louisiana", "Maine": "Augusta, Maine",
    "Maryland": "Annapolis, Maryland", "Massachusetts": "Boston", "Michigan": "Lansing, Michigan",
    "Minnesota": "Saint Paul, Minnesota", "Mississippi": "Jackson, Mississippi",
    "Missouri": "Jefferson City, Missouri", "Montana": "Helena, Montana", "Nebraska": "Lincoln, Nebraska",
    "Nevada": "Carson City, Nevada", "New Hampshire": "Concord, New Hampshire",
    "New Jersey": "Trenton, New Jersey", "New Mexico": "Santa Fe, New Mexico", "New York": "Albany, New York",
    "North Carolina": "Raleigh, North Carolina", "North Dakota": "Bismarck, North Dakota",
    "Ohio": "Columbus, Ohio", "Oklahoma": "Oklahoma City", "Oregon": "Salem, Oregon",
    "Pennsylvania": "Harrisburg, Pennsylvania", "Rhode Island": "Providence, Rhode Island",
    "South Carolina": "Columbia, South Carolina", "South Dakota": "Pierre, South Dakota",
    "Tennessee": "Nashville, Tennessee", "Texas": "Austin, Texas", "Utah": "Salt Lake City",
    "Vermont": "Montpelier, Vermont", "Virginia": "Richmond, Virginia", "Washington": "Olympia, Washington",
    "West Virginia": "Charleston, West Virginia", "Wisconsin": "Madison, Wisconsin",
    "Wyoming": "Cheyenne, Wyoming",
}
WORLD_TITLES = {
    "Algeria": "Algiers", "Angola": "Luanda", "Benin": "Porto-Novo", "Botswana": "Gaborone",
    "Burkina Faso": "Ouagadougou", "Burundi": "Gitega", "Cameroon": "Yaoundé", "Cape Verde": "Praia",
    "Central African Republic": "Bangui", "Chad": "N'Djamena", "Comoros": "Moroni, Comoros",
    "Democratic Republic of the Congo": "Kinshasa", "Djibouti": "Djibouti (city)", "Egypt": "Cairo",
    "Equatorial Guinea": "Ciudad de la Paz", "Eritrea": "Asmara", "Eswatini": "Mbabane",
    "Ethiopia": "Addis Ababa", "Gabon": "Libreville", "Gambia": "Banjul", "Ghana": "Accra",
    "Guinea": "Conakry", "Guinea-Bissau": "Bissau", "Ivory Coast": "Yamoussoukro", "Kenya": "Nairobi",
    "Lesotho": "Maseru", "Liberia": "Monrovia", "Libya": "Tripoli, Libya", "Madagascar": "Antananarivo",
    "Malawi": "Lilongwe", "Mali": "Bamako", "Mauritania": "Nouakchott", "Mauritius": "Port Louis",
    "Morocco": "Rabat", "Mozambique": "Maputo", "Namibia": "Windhoek", "Niger": "Niamey",
    "Nigeria": "Abuja", "Republic of the Congo": "Brazzaville", "Rwanda": "Kigali",
    "Sao Tome and Principe": "São Tomé", "Senegal": "Dakar", "Seychelles": "Victoria, Seychelles",
    "Sierra Leone": "Freetown", "Somalia": "Mogadishu", "South Africa": "Pretoria", "South Sudan": "Juba",
    "Sudan": "Khartoum", "Tanzania": "Dodoma", "Togo": "Lomé", "Tunisia": "Tunis", "Uganda": "Kampala",
    "Zambia": "Lusaka", "Zimbabwe": "Harare",
    "Antigua and Barbuda": "St. John's, Antigua and Barbuda", "Argentina": "Buenos Aires",
    "Australia": "Canberra", "Bahamas": "Nassau, Bahamas", "Barbados": "Bridgetown", "Belize": "Belmopan",
    "Bolivia": "Sucre", "Brazil": "Brasília", "Canada": "Ottawa", "Chile": "Santiago",
    "Colombia": "Bogotá", "Costa Rica": "San José, Costa Rica", "Cuba": "Havana", "Dominica": "Roseau",
    "Dominican Republic": "Santo Domingo", "Ecuador": "Quito", "El Salvador": "San Salvador",
    "Fiji": "Suva", "Grenada": "St. George's, Grenada", "Guatemala": "Guatemala City",
    "Guyana": "Georgetown, Guyana", "Haiti": "Port-au-Prince", "Honduras": "Tegucigalpa",
    "Jamaica": "Kingston, Jamaica", "Kiribati": "South Tarawa", "Marshall Islands": "Majuro",
    "Mexico": "Mexico City", "Micronesia": "Palikir", "Nauru": "Yaren", "New Zealand": "Wellington",
    "Nicaragua": "Managua", "Palau": "Ngerulmud", "Panama": "Panama City", "Papua New Guinea": "Port Moresby",
    "Paraguay": "Asunción", "Peru": "Lima", "Saint Kitts and Nevis": "Basseterre", "Saint Lucia": "Castries",
    "Saint Vincent and the Grenadines": "Kingstown", "Samoa": "Apia", "Solomon Islands": "Honiara",
    "Suriname": "Paramaribo", "Tonga": "Nukuʻalofa", "Trinidad and Tobago": "Port of Spain",
    "Tuvalu": "Funafuti", "United States": "Washington, D.C.", "Uruguay": "Montevideo",
    "Vanuatu": "Port Vila", "Venezuela": "Caracas",
    "Afghanistan": "Kabul", "Armenia": "Yerevan", "Azerbaijan": "Baku", "Bahrain": "Manama",
    "Bangladesh": "Dhaka", "Bhutan": "Thimphu", "Brunei": "Bandar Seri Begawan", "Cambodia": "Phnom Penh",
    "China": "Beijing", "East Timor": "Dili", "Georgia": "Tbilisi", "India": "New Delhi",
    "Indonesia": "Jakarta", "Iran": "Tehran", "Iraq": "Baghdad", "Israel": "Jerusalem", "Japan": "Tokyo",
    "Jordan": "Amman", "Kazakhstan": "Astana", "Kuwait": "Kuwait City", "Kyrgyzstan": "Bishkek",
    "Laos": "Vientiane", "Lebanon": "Beirut", "Malaysia": "Kuala Lumpur", "Maldives": "Malé",
    "Mongolia": "Ulaanbaatar", "Myanmar": "Naypyidaw", "Nepal": "Kathmandu", "North Korea": "Pyongyang",
    "Oman": "Muscat", "Pakistan": "Islamabad", "Palestine": "Ramallah", "Philippines": "Manila",
    "Qatar": "Doha", "Saudi Arabia": "Riyadh", "Singapore": "Singapore", "South Korea": "Seoul",
    "Sri Lanka": "Sri Jayawardenepura Kotte", "Syria": "Damascus", "Taiwan": "Taipei",
    "Tajikistan": "Dushanbe", "Thailand": "Bangkok", "Turkey": "Ankara", "Turkmenistan": "Ashgabat",
    "United Arab Emirates": "Abu Dhabi", "Uzbekistan": "Tashkent", "Vietnam": "Hanoi", "Yemen": "Sanaa",
    "Albania": "Tirana", "Andorra": "Andorra la Vella", "Austria": "Vienna", "Belarus": "Minsk",
    "Belgium": "Brussels", "Bosnia and Herzegovina": "Sarajevo", "Bulgaria": "Sofia", "Croatia": "Zagreb",
    "Cyprus": "Nicosia", "Czech Republic": "Prague", "Denmark": "Copenhagen", "Estonia": "Tallinn",
    "Finland": "Helsinki", "France": "Paris", "Germany": "Berlin", "Greece": "Athens", "Hungary": "Budapest",
    "Iceland": "Reykjavík", "Ireland": "Dublin", "Italy": "Rome", "Kosovo": "Pristina", "Latvia": "Riga",
    "Liechtenstein": "Vaduz", "Lithuania": "Vilnius", "Luxembourg": "Luxembourg City", "Malta": "Valletta",
    "Moldova": "Chișinău", "Monaco": "Monaco", "Montenegro": "Podgorica", "Netherlands": "Amsterdam",
    "North Macedonia": "Skopje", "Norway": "Oslo", "Poland": "Warsaw", "Portugal": "Lisbon",
    "Romania": "Bucharest", "Russia": "Moscow", "San Marino": "City of San Marino", "Serbia": "Belgrade",
    "Slovakia": "Bratislava", "Slovenia": "Ljubljana", "Spain": "Madrid", "Sweden": "Stockholm",
    "Switzerland": "Bern", "Ukraine": "Kyiv", "United Kingdom": "London", "Vatican City": "Vatican City",
}

# Hand curation, filled in during review -------------------------------------
# key ("us:Idaho") -> Commons file name to use instead of the infobox choice
IMAGE_OVERRIDE = {
    "world:Central African Republic": "The Bangui City.jpg",                     # infobox image is a collage
    "world:Djibouti": "Minaret of Hamoudi Mosque overlooking Djibouti City's central bus terminal (May 2024).jpg",  # collage
    "world:Eritrea": "Asmara panorama, Eritrea.jpg",                             # collage
    "world:Suriname": "Wiki Loves Monuments 2022 Presidentieel Paleis in Suriname (cropped).jpg",                               
    "world:Singapore": "Marina Bay, Financial District and Singapore River (35622190292).jpg",  # lead photo is a train
    "world:Monaco": "Monaco - panoramio (68).jpg",                            # lead photo is a single building
    "world:Benin": "Grande Mosquee Porto-Novo Benin Joseph Herve Ahissou.jpg",   # skyline photo is blurry
    "world:Uganda": "KampalaSkyline.jpg",                                        # lead photo is mostly power lines
}
# key -> short plain description of the photo (no city / state / country name)
IMAGE_ALT = {
    "us:Alabama": "Aerial view of a downtown with mid-rise towers beside a wide river",
    "us:Alaska": "Cruise ship in a blue harbor beneath forested mountains, with a small town along the shore",
    "us:Arizona": "Aerial view of downtown towers with desert mountains in the distance",
    "us:Arkansas": "Aerial view of downtown towers beside a river under a blue sky",
    "us:California": "Golden vertical-lift bridge across a river with a downtown skyline behind it",
    "us:Colorado": "Downtown skyline with snowy mountains on the horizon above a green park",
    "us:Connecticut": "Skyline of tall buildings among autumn-colored trees under a cloudy sky",
    "us:Delaware": "Tree-lined main street with brick storefronts and parked cars",
    "us:Florida": "Low-rise government buildings among green treetops seen from above",
    "us:Georgia": "Dense skyline of glass towers in midtown seen from above",
    "us:Hawaii": "Beachfront high-rises along a blue coastline below a green hillside",
    "us:Idaho": "Downtown buildings at the end of a tree-lined avenue below golden foothills",
    "us:Illinois": "Stone building with a red dome on a downtown street corner",
    "us:Indiana": "Downtown towers and a sports arena seen from above",
    "us:Iowa": "Skyline of glass towers beyond a river and a bridge on a snowy day",
    "us:Kansas": "Distant downtown buildings rising above a wide band of green treetops",
    "us:Kentucky": "Domed stone capitol building behind bare trees under a cloudy sky",
    "us:Louisiana": "Distant downtown towers behind a stadium rooftop, with a tall radio mast",
    "us:Maine": "Aerial view of a river town with a bridge crossing the water",
    "us:Maryland": "Brick-paved street lined with shops and a church steeple at the end",
    "us:Massachusetts": "Waterfront skyline of towers across a harbor with a small boat",
    "us:Michigan": "Low skyline with a central tower stretching along the horizon beneath clouds",
    "us:Minnesota": "Skyline of tall buildings beyond a highway bridge and a river",
    "us:Mississippi": "Government buildings and treetops stretching toward the horizon",
    "us:Missouri": "Stone capitol with a tall dome and a columned entrance under puffy clouds",
    "us:Montana": "Hilltop houses in a valley with distant mountains and a wide sky",
    "us:Nebraska": "Aerial view of downtown streets with a tall, slender tower topped by a dome",
    "us:Nevada": "Aerial view of city blocks with a desert mountain on the horizon",
    "us:New Hampshire": "White stone statehouse with a gold dome and flags under a deep blue sky",
    "us:New Jersey": "Aerial view of a river bend with low downtown buildings and trees",
    "us:New Mexico": "Long adobe building with a covered porch and people walking along it",
    "us:New York": "Aerial view of downtown towers beside a wide river",
    "us:North Carolina": "Sunlit downtown skyline with green parkland in the foreground",
    "us:North Dakota": "Aerial view of a grid of downtown streets and low buildings",
    "us:Ohio": "Skyline of towers beside a river with a long bridge",
    "us:Oklahoma": "Skyline with a tall blue-glass tower above a convention center roof",
    "us:Oregon": "Downtown rooftops and a church spire among leafy trees seen from above",
    "us:Pennsylvania": "Low skyline along a wide river under a partly cloudy sky",
    "us:Rhode Island": "Skyline across a river with a teal arched pedestrian bridge",
    "us:South Carolina": "Downtown buildings behind a park of autumn-colored trees",
    "us:South Dakota": "Main street with old brick storefronts and parked cars",
    "us:Tennessee": "Skyline behind a river with an old iron bridge and green trees",
    "us:Texas": "Downtown towers beside a bend of a calm blue river",
    "us:Utah": "Downtown skyline beneath snow-capped mountains",
    "us:Vermont": "White-columned statehouse with a gold dome in front of a forested hill",
    "us:Virginia": "Downtown towers behind a brick building and green treetops",
    "us:Washington": "Calm lake with a tree-lined shore and a few distant buildings",
    "us:West Virginia": "Downtown buildings along a river with a wooded bluff behind",
    "us:Wisconsin": "Aerial view of a lakeshore with boat piers and buildings on a narrow strip of land",
    "us:Wyoming": "Low-rise downtown and tree-lined streets under a blue sky",
    "world:Algeria": "Hillside city of white buildings sloping down to a hazy blue bay",
    "world:Angola": "Aerial view of a curved bay with a waterfront road and dense towers",
    "world:Benin": "Ornate weathered mosque with a pale tower beside a street where people walk",
    "world:Botswana": "Modern office buildings across a wide plain with distant hills",
    "world:Burkina Faso": "Red water tower and low buildings along a dusty street seen from above",
    "world:Burundi": "Hillsides covered with houses and trees beneath a cloudy sky",
    "world:Cameroon": "Office tower with a huge rounded brown building in front",
    "world:Cape Verde": "Dry hills and a valley dotted with palm trees and low houses",
    "world:Central African Republic": "Dusty street corner with a bakery storefront and people standing outside",
    "world:Chad": "Two flat-roofed museum buildings across a wide green lawn",
    "world:Comoros": "Harbor with small boats and white waterfront buildings under storm clouds",
    "world:Democratic Republic of the Congo": "Towers and rooftops glowing in warm evening light under a bright blue sky",
    "world:Djibouti": "White minaret above a busy bus terminal and rooftops",
    "world:Egypt": "Wide river crossed by a bridge with a lit-up skyline at dusk",
    "world:Equatorial Guinea": "Ceremonial gate with elephant statues beside a curving road lined with palm trees",
    "world:Eritrea": "Hazy streets and mid-rise buildings seen from a high viewpoint",
    "world:Eswatini": "Green hills and scrubland with houses spread across the valley",
    "world:Ethiopia": "Glowing tall tower and city lights beneath a dark night sky",
    "world:Gabon": "Seafront boulevard with offices curving along a bright blue ocean",
    "world:Gambia": "Large white triumphal arch over a road with a beach nearby",
    "world:Ghana": "Aerial view of modern office towers surrounded by trees and busy roads",
    "world:Guinea": "Coastal city seen from a drone, with rooftops and a mosque in a haze",
    "world:Guinea-Bissau": "Busy street with cars, pickup trucks and crowds in front of old buildings",
    "world:Ivory Coast": "Green fields and a lake with a distant white building on the horizon",
    "world:Kenya": "Distant high-rise skyline rising behind a thick band of forest",
    "world:Lesotho": "Busy downtown street with shops, parked cars and a hotel under a blue sky",
    "world:Liberia": "Hillside city with a wide river and low towers seen from a leafy lookout",
    "world:Libya": "Waterfront at dusk with lit towers reflected in calm water",
    "world:Madagascar": "City on hillsides around a small lake with a monument on an island",
    "world:Malawi": "Tall slim clock tower memorial on a stepped base under a cloudy sky",
    "world:Mali": "Bronze soldiers monument framed by palm trees in front of a white arcaded building",
    "world:Mauritania": "Aerial view of a dense desert city with a dark band of trees",
    "world:Mauritius": "White high-rise buildings and a harbor beside the sea",
    "world:Morocco": "Old fortress walls above a harbor with fishing boats",
    "world:Mozambique": "Aerial view of dense high-rises along a curving bay",
    "world:Namibia": "Red-roofed church with a Gothic spire above a downtown, with mountains behind",
    "world:Niger": "Dusty road and market stalls under trees, seen from a high point",
    "world:Nigeria": "Two glass skyscrapers seen from below next to a palm frond",
    "world:Republic of the Congo": "Aerial view of towers and rooftops along a hazy river",
    "world:Rwanda": "Tree-lined highway and green hills with apartment blocks in a growing city",
    "world:Sao Tome and Principe": "Narrow street with pastel colonial buildings and parked cars",
    "world:Senegal": "Aerial view of a landscaped square surrounded by apartment blocks and a distant port",
    "world:Seychelles": "Small silver clock tower on a street with palm trees and green hills",
    "world:Sierra Leone": "Aerial view of a green hillside city along a wide estuary",
    "world:Somalia": "Seafront with white buildings seen from the water under a bright sky",
    "world:South Africa": "Wide skyline of towers seen across green trees from a hilltop",
    "world:South Sudan": "Row of flagpoles with fluttering flags beside a road where people and a motorbike pass",
    "world:Sudan": "Calm river at dusk with distant towers and one lit skyscraper",
    "world:Tanzania": "Pink arcaded mosque with small domes under a blue sky",
    "world:Togo": "Coastline and green rooftops seen from a high floor, with the sea beyond",
    "world:Tunisia": "Tree-lined boulevard leading toward the port past a tall dark tower",
    "world:Uganda": "Cluster of high-rises beyond low rooftops and red earth",
    "world:Zambia": "Downtown towers with a tall sign-topped building and a statue in a green square",
    "world:Zimbabwe": "Curved hotel tower behind bright green trees and a festive tent",
    "world:Afghanistan": "Snow-capped mountains above a hillside city of mid-rise buildings",
    "world:Armenia": "Twin-peaked snowy volcano rising above a city of low buildings",
    "world:Azerbaijan": "Flame-shaped glass towers lit in purple above a city at night",
    "world:Bahrain": "Skyline with twin sail-shaped towers behind a curved sandy beach",
    "world:Bangladesh": "Dense high-rise districts seen from a drone on a clear day",
    "world:Bhutan": "Large white fortress-monastery with sloping roofs above a snowy field",
    "world:Brunei": "Waterfront row of buildings across a wide river",
    "world:Cambodia": "Dense skyline of towers and apartment blocks under a hazy sky",
    "world:China": "Skyline of skyscrapers with a tall slender tower rising from the center",
    "world:East Timor": "Pale colonnaded palace with palm trees beside an empty roundabout",
    "world:Georgia": "Hilly city with a river, bridges and a hot air balloon over the rooftops",
    "world:India": "Large domed sandstone palace with a columned portico and wide forecourt",
    "world:Indonesia": "Fountain roundabout with a statue and tall glass hotels behind",
    "world:Iran": "Snow-covered mountains above a hazy city with green trees",
    "world:Iraq": "Aerial view of a river crossing a hazy city with a large palace in front",
    "world:Israel": "Golden dome of an ancient shrine above old stone walls and rooftops",
    "world:Japan": "Skyscrapers in a dense district with a snow-capped volcano behind them",
    "world:Jordan": "Gray towers rising above hilltop apartment blocks in a dusty haze",
    "world:Kazakhstan": "Tall glass tower and a turquoise arched building beyond a reedy riverbank",
    "world:Kuwait": "Curved glass towers above low rooftops and a parking area",
    "world:Kyrgyzstan": "White columned government hall behind a street of cars and red flowers",
    "world:Laos": "Ornate triumphal arch with tiered roofs, palm trees and a garden path",
    "world:Lebanon": "Marina and curved waterfront with tall modern towers",
    "world:Malaysia": "Twin towers and other skyscrapers glowing at night",
    "world:Maldives": "Densely built small island surrounded by deep blue sea",
    "world:Mongolia": "Downtown streets with a blue curved glass tower and hills in the distance",
    "world:Myanmar": "Colored fountain jets lit at dusk in a large park",
    "world:Nepal": "Tiered wooden temples and a tall stone pillar in a busy old square",
    "world:North Korea": "River crossing with a bridge and a pyramid-shaped tower among apartment blocks",
    "world:Oman": "Seaside promenade with white buildings and rocky hills across the bay",
    "world:Pakistan": "Highway leading toward snow-dusted hills past a mosque with an angular roof",
    "world:Palestine": "Rooftops of a hillside town under a bright orange sunset sky",
    "world:Philippines": "Treetops and a distant skyline of towers at sunset",
    "world:Qatar": "Skyline of glass towers across calm water on a hazy day",
    "world:Saudi Arabia": "Evening skyline with a tall open-topped tower and curved glass buildings",
    "world:Singapore": "Waterfront skyline at sunset with a ship-topped hotel and glass towers",
    "world:South Korea": "Dense city lights and a tall tower on a hill at dusk",
    "world:Sri Lanka": "Calm lake reflecting clouds, with apartment towers behind the trees",
    "world:Syria": "Hazy plain of dense rooftops stretching to the horizon",
    "world:Taiwan": "Tall bamboo-shaped glass skyscraper rising above a hillside city",
    "world:Tajikistan": "Colorful mid-rise buildings among trees under a hazy sky",
    "world:Thailand": "Skyline of towers at dusk with a glass tower with a notched top",
    "world:Turkey": "Modern glass buildings and blossoming trees in a park under cloudy skies",
    "world:Turkmenistan": "White-marble palace with golden domes and horse statues in front of mountains",
    "world:United Arab Emirates": "Waterfront skyline of towers across blue sea with small sailboats",
    "world:Uzbekistan": "Tall glass office tower amid new buildings above a green park",
    "world:Vietnam": "Lit-up high-rises at sunset with a mountain silhouette behind",
    "world:Yemen": "Multi-story mud-brick houses with white decorated windows and a slender minaret",
    "world:Albania": "Square with a bronze horseman statue and yellow government buildings",
    "world:Andorra": "Mountain valley town with green slopes and a long stone building",
    "world:Austria": "Aerial view of a formal garden and palaces with a tower on the horizon",
    "world:Belarus": "Modern glass buildings and a park with a sloping lawn",
    "world:Belgium": "Historic guildhalls and a Gothic tower around a square carpeted with flower patterns",
    "world:Bosnia and Herzegovina": "Hillside city with red roofs, minarets and a river",
    "world:Bulgaria": "Aerial view of rooftops and a green dome with a mountain behind",
    "world:Croatia": "Market square with red umbrellas below a twin-spired cathedral",
    "world:Cyprus": "City skyline with a tall tower at sunset with orange clouds",
    "world:Czech Republic": "Castle on a hill above a river and a bridge crowded with people at dusk",
    "world:Denmark": "Green copper dome and rooftops with the sea beyond",
    "world:Estonia": "Medieval red-roofed towers and a church spire among green treetops",
    "world:Finland": "Boulevard with older stone buildings seen from above, with a tower at left",
    "world:France": "Iron lattice tower above rooftops and bridges over a river",
    "world:Germany": "Museum buildings beside a canal with a tall TV tower beyond",
    "world:Greece": "Ancient hilltop temple glowing at sunrise above city lights",
    "world:Hungary": "Wide river with bridges between two halves of the city, seen from a hill",
    "world:Iceland": "Colorful rooftops and streets with the sea and mountains beyond",
    "world:Ireland": "Aerial view of a river with a curved footbridge between modern office blocks",
    "world:Italy": "Rooftops and domes with a large white monument on a hill",
    "world:Kosovo": "Boulevard and park with a large church and tall buildings",
    "world:Latvia": "Old town of steep red roofs and spires beside a wide river",
    "world:Liechtenstein": "Hillside town with vineyards and a mountain ridge behind",
    "world:Lithuania": "Red rooftops and church towers of an old town at golden sunset",
    "world:Luxembourg": "Illuminated old stone fortifications and a church above a winding road at night",
    "world:Malta": "Honey-colored harbor bastions and domes at sunset beside the sea",
    "world:Moldova": "Neoclassical theater with columns on a city street with parked cars",
    "world:Monaco": "Ornate casino building with twin towers and a palm tree",
    "world:Montenegro": "Aerial view of modern buildings and a round building among trees with mountains behind",
    "world:Netherlands": "Aerial view of concentric canals and dense rooftops beside a river",
    "world:North Macedonia": "View over a river and rooftops with a domed building and a mountain behind",
    "world:Norway": "Waterfront at sunset with a long low modern building",
    "world:Poland": "Skyscrapers with one tall glass tower and a Soviet-era spire at right",
    "world:Portugal": "Red rooftops at sunset with a suspension bridge across the river",
    "world:Romania": "Avenue and stately stone buildings around a plaza seen from above",
    "world:Russia": "Colorful onion domes and a red brick tower on a sunny square",
    "world:San Marino": "Steep rocky mountain topped by fortress towers above green hills",
    "world:Serbia": "Hazy rooftop view with a large green-domed church on the horizon",
    "world:Slovakia": "River flowing past a hilltop castle and a bridge",
    "world:Slovenia": "Red-tiled roofs and a river with a castle tower in the foreground and hills behind",
    "world:Spain": "Rooftop view of modern towers and old buildings stretching to the horizon",
    "world:Sweden": "Row of historic waterfront houses with church spires across the water",
    "world:Switzerland": "Large sandstone parliament building with a green dome and a wide plaza",
    "world:Ukraine": "Monument column and arched promenade on a big square under a cloudy sky",
    "world:United Kingdom": "Bridge and towers along a river at dusk, with a pointed glass skyscraper",
    "world:Vatican City": "Gardens, courtyards and palace roofs seen from above, with white statues at the bottom edge",
    "world:Antigua and Barbuda": "Harbor with cruise ships and houses climbing green hills",
    "world:Argentina": "Modern waterfront towers beside old brick docks seen from above",
    "world:Australia": "Lake and a hillside parliament building seen from a lookout over suburbs",
    "world:Bahamas": "Aerial view of a harbor, a resort and downtown beside turquoise water",
    "world:Barbados": "Aerial view of a coastal town with a harbor and turquoise water",
    "world:Belize": "Modern government building with a cannon and palm trees",
    "world:Bolivia": "Aerial view of red-tiled rooftops and a white colonial plaza",
    "world:Brazil": "Monument fountain on a wide plaza with a long line of ministry buildings",
    "world:Canada": "Gothic Revival parliament building with a tall clock tower under a blue sky",
    "world:Chile": "Hazy city with one tall glass tower and brown mountains behind",
    "world:Colombia": "City of towers spreading across a high valley with mountains behind",
    "world:Costa Rica": "Dense rooftops with a stadium and green mountains in the distance",
    "world:Cuba": "Seawall road lined with pastel, weathered buildings on a hazy day",
    "world:Dominica": "Harbor and colorful waterfront buildings below a steep green mountain",
    "world:Dominican Republic": "Tall apartments among trees with the sea in the distance",
    "world:Ecuador": "City sprawl in a valley with a domed arena and a green ridge beyond",
    "world:El Salvador": "Tall white monument with a globe on top above a plaza and stairs",
    "world:Fiji": "Waterfront concrete building with palm trees and a still green inlet",
    "world:Grenada": "Hillside town of small houses curving around a calm bay",
    "world:Guatemala": "Cluster of high-rise apartment towers and trees",
    "world:Guyana": "Pale pink neoclassical government building with a cannon on the lawn",
    "world:Haiti": "Aerial view of docks and dense neighborhoods beside a turquoise harbor",
    "world:Honduras": "Hazy city sprawl across hills with a few towers",
    "world:Jamaica": "White two-story mansion with wide balconies among palms and flowers",
    "world:Kiribati": "Narrow strip of land between a turquoise lagoon and the open sea",
    "world:Marshall Islands": "Palm trees leaning over a white sand beach",
    "world:Mexico": "Aerial view of a dense city with a tall tower and a green park",
    "world:Micronesia": "Low pavilion-style building with a garden and a curved driveway",
    "world:Nauru": "Tropical garden with a white obelisk, a low building and a bare tree",
    "world:New Zealand": "Hills curving around a blue harbor with a dense downtown by the water",
    "world:Nicaragua": "Low hazy skyline with scattered towers under big clouds",
    "world:Palau": "Capitol building with a white dome and tall columns",
    "world:Panama": "Aerial view of a narrow peninsula and a wide channel through green land under clouds",
    "world:Papua New Guinea": "Harbor town on a hilly shore with small islands in the distance",
    "world:Paraguay": "Skyline of towers across a green, flat shoreline",
    "world:Peru": "Coastal cliffs and a dense city beside the sea",
    "world:Saint Kitts and Nevis": "Marina full of yachts below a green volcano",
    "world:Saint Lucia": "Bay with a harbor and town between green hills",
    "world:Saint Vincent and the Grenadines": "Hillside town of white and colorful houses above a harbor",
    "world:Samoa": "Government office tower with a patterned facade beside a waterfront",
    "world:Solomon Islands": "Hillside suburb with palm trees and a view of the sea",
    "world:Suriname": "White wooden presidential palace with arched verandas behind a hedge",
    "world:Tonga": "White wooden palace with a red roof and gables on a green lawn",
    "world:Trinidad and Tobago": "Glass towers glowing at dusk with domed buildings in the foreground",
    "world:Tuvalu": "Small airliner parked on a grass-edged runway beside the terminal",
    "world:United States": "White dome of a legislative building rising above trees and a sidewalk",
    "world:Uruguay": "Dense cityscape beside a wide bay under a bright sky",
    "world:Vanuatu": "Bay with a cruise ship and a hilly shoreline under cloud",
    "world:Venezuela": "Valley city of towers with hills covered by clouds",
}
# key -> {label: value or None (drop)}; applied last
STAT_OVERRIDE = {
    # Founded: only the infobox founded/settled/established date or a clear article statement is used
    "us:North Carolina": {"Founded": "1792"},      # article: "officially established in 1792"
    "us:Virginia": {"Founded": "1737"},            # article: "Founded in 1737" (infobox only has incorporation, 1742)
    "us:Minnesota": {"Founded": None},             # only incorporation (1854) is stated; no founding date
    "us:Mississippi": {"Founded": None},           # only incorporation (1822)
    "world:Singapore": {"Founded": "1819"},        # article: Raffles established Singapore as a trading post in 1819
    "world:Colombia": {"Founded": "1538"},         # infobox lists pre-colonial Bacata and 6 Aug 1538 (Santa Fe de Bogota)
    "world:Egypt": {"Founded": "969"},             # infobox: first foundation 641-642 (Fustat), last foundation 969 (Cairo)
    "world:Israel": {"Founded": "c. 3000 BC"},     # infobox: Gihon Spring settlement 3000-2800 BCE
    "world:Bulgaria": {"Founded": "c. 6000 BC"},   # infobox: Neolithic settlement 5500-6000 BC
    "world:Afghanistan": {"Founded": None},        # Wikidata value not supported by the article
    "world:Bhutan": {"Founded": None},             # Wikidata value is the date it became capital
    "world:East Timor": {"Founded": None},
    "world:Iran": {"Founded": None},               # Wikidata value is the date it became capital
    "world:South Korea": {"Founded": None},
    "world:Germany": {"Founded": None},
    "world:Iceland": {"Founded": None},            # Wikidata value is the 1786 town charter
    "world:Ireland": {"Founded": None},            # infobox says "Unknown"
    "world:Liechtenstein": {"Founded": None},
    "world:Sweden": {"Founded": None},
    "world:Antigua and Barbuda": {"Founded": None},
    "world:Palau": {"Founded": None},              # Wikidata value is when the capital opened
    "world:Tonga": {"Founded": None},
    # Population / Area where the infobox is a data template and Wikidata disagrees with the live infobox
    "world:Liberia": {"Population": "1,761,032 (2022)"},   # wikitext has a typo (1,7610,32); live infobox shows 1,761,032
    "world:France": {"Population": "2,047,602 (2026)"},    # live infobox: Population (Jan 2026)
    "world:Albania": {"Population": None},                 # infobox gives only urban area figures
    "world:Montenegro": {"Population": "179,505 (2023)"},  # article demographics: 179,505 (2023 census)
    "world:Australia": {"Area": "910 sq mi", "Population": "484,630 (2025)"},  # live infobox: 2,358 km2; 484,630 (June 2025)
    "world:Finland": {"Area": "276 sq mi"},                # live infobox: 715.48 km2 total (83 sq mi is land only)
    "world:Latvia": {"Area": "117 sq mi"},                 # live infobox: 304 km2
    "world:Vatican City": {"Area": "0.19 sq mi"},          # live infobox: 0.49 km2
    # Rank text cleanup
    "world:Yemen": {"Founded": None},              # Wikidata value (1167) not supported by the article
    "world:El Salvador": {"Rank": "1st in El Salvador"},
    "us:New Jersey": {"Rank": "10th in New Jersey, 383rd in the U.S."},
    "world:Luxembourg": {"Rank": "1st of 100 communes"},
    "world:Cyprus": {"Rank": None},                        # infobox text ("2nd municipality, 1st urban") is ambiguous
    "world:Trinidad and Tobago": {"Rank": "3rd in Trinidad and Tobago"},
}
# key -> title override (after review)
TITLE_OVERRIDE = {}

BAD_NAME = re.compile(r"(?i)\b(flag|flags|seal|coat of arms|arms|logo|locator|location|map|maps|emblem|banner|"
                      r"blason|escudo|wappen|coa|shield|symbol|icon|signature|bandera|drapeau|"
                      r"relief|diagram|chart)\b")
COLLAGE_NAME = re.compile(r"(?i)(montage|collage|collag|mosaic|composite|panel|compilation|banner)")
IMG_EXT = re.compile(r"(?i)\.(jpe?g|png|tiff?|webp)$")


# --------------------------------------------------------------------------
# HTTP with cache
# --------------------------------------------------------------------------
_last_call = [0.0]


def _throttle(gap):
    wait = gap - (time.time() - _last_call[0])
    if wait > 0:
        time.sleep(wait)
    _last_call[0] = time.time()


def http_get(url, cache_sub, gap, binary=False, tries=6):
    os.makedirs(os.path.join(CACHE_DIR, cache_sub), exist_ok=True)
    key = hashlib.md5(url.encode()).hexdigest()
    path = os.path.join(CACHE_DIR, cache_sub, key)
    if os.path.exists(path):
        with open(path, "rb") as f:
            data = f.read()
        return data if binary else data.decode("utf-8")
    delay = 5
    for attempt in range(tries):
        _throttle(gap)
        print(f"  GET {url[:130]} (try {attempt + 1})", file=sys.stderr, flush=True)
        req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept-Encoding": "identity"})
        try:
            with urllib.request.urlopen(req, timeout=90) as r:
                data = r.read()
            with open(path, "wb") as f:
                f.write(data)
            return data if binary else data.decode("utf-8")
        except urllib.error.HTTPError as e:
            if e.code in (429, 500, 502, 503, 504) and attempt < tries - 1:
                try:
                    ra = int(e.headers.get("Retry-After", "0"))
                except ValueError:
                    ra = 0
                time.sleep(max(delay, ra + 1))
                delay *= 2
                continue
            raise
        except (urllib.error.URLError, TimeoutError, ConnectionError):
            if attempt < tries - 1:
                time.sleep(delay)
                delay *= 2
                continue
            raise


# key -> vertical crop position as a fraction of the spare height (0 = top edge, 0.5 = centre, default).
# Only where the centred crop plainly cut off the subject (tall tower / dome tip).
CROP_VBIAS = {
    "us:New Hampshire": 0.20,
    "world:Canada": 0.03,
    "world:United States": 0.17,
    "world:Zambia": 0.0,   # tower-top antennas touch the top of the source; nothing above to include
    "world:Yemen": 0.0,    # minaret tip
    "world:Mali": 0.20,    # statue top
}

# key -> horizontal crop position as a fraction of the spare width (0 = left edge, 0.5 = centre, default).
# Only for wide sources where the centred crop cut off the subject.
CROP_HBIAS = {
    "world:Singapore": 0.17,  # Marina Bay Sands towers (source is a 3.8:1 panorama)
    "world:Denmark": 0.12,    # green church dome
}


def crop_16x10(im, vbias=0.5, hbias=0.5):
    """Crop to exactly 16:10 (centred unless vbias/hbias say otherwise), resize to BOX_W x BOX_H with Lanczos; never upscale (a smaller crop keeps its size)."""
    W, H = im.size
    h = min(H, W * 5 // 8)
    h -= h % 5
    w = h * 8 // 5
    left, top = int((W - w) * hbias), round((H - h) * vbias)
    im = im.crop((left, top, left + w, top + h))
    if w > BOX_W:
        im = im.resize((BOX_W, BOX_H), Image.LANCZOS)
    return im


def encode_city_photo(im, vbias=0.5, hbias=0.5):
    """Return (avif_bytes, webp_bytes, avif_quality, webp_quality) for a PIL image, no metadata."""
    if im.mode != "RGB":
        im = im.convert("RGB")
    im = crop_16x10(im, vbias, hbias)
    out = []
    for fmt, quals, cap, kw in (("AVIF", AVIF_QUALITIES, AVIF_CAP, {"speed": 4}),
                                ("WEBP", WEBP_QUALITIES, WEBP_CAP, {"method": 6})):
        # Normally the first fitting quality wins at full size.  A very noisy photo that
        # still misses the cap at the lowest quality is shrunk 10% at a time (stays 16:10).
        for sc in (1.0, 0.9, 0.8, 0.7):
            im2 = im
            if sc < 1.0:
                h2 = max(5, round(im.size[1] * sc / 5) * 5)
                im2 = im.resize((h2 * 8 // 5, h2), Image.LANCZOS)
            for q in quals:
                buf = io.BytesIO()
                im2.save(buf, fmt, quality=q, **kw)
                data = buf.getvalue()
                if len(data) <= cap:
                    break
            if len(data) <= cap:
                break
        out += [data, q]
    return out[0], out[2], out[1], out[3]


def api_json(base, params, sub="api"):
    q = urllib.parse.urlencode(sorted(params.items()))
    return json.loads(http_get(base + "?" + q, sub, API_SLEEP))


# --------------------------------------------------------------------------
# Wikitext helpers
# --------------------------------------------------------------------------
def find_matching(text, start):
    """text[start:start+2] == '{{'; return index just after the matching '}}'."""
    depth = 0
    i = start
    n = len(text)
    while i < n - 1:
        two = text[i:i + 2]
        if two == "{{":
            depth += 1
            i += 2
        elif two == "}}":
            depth -= 1
            i += 2
            if depth == 0:
                return i
        else:
            i += 1
    return None


def split_params(body):
    """Split template body on top-level pipes."""
    parts, cur = [], []
    depth_t = depth_l = 0
    i = 0
    n = len(body)
    while i < n:
        two = body[i:i + 2]
        if two == "{{":
            depth_t += 1; cur.append(two); i += 2; continue
        if two == "}}":
            depth_t -= 1; cur.append(two); i += 2; continue
        if two == "[[":
            depth_l += 1; cur.append(two); i += 2; continue
        if two == "]]":
            depth_l -= 1; cur.append(two); i += 2; continue
        c = body[i]
        if c == "|" and depth_t == 0 and depth_l == 0:
            parts.append("".join(cur)); cur = []
        else:
            cur.append(c)
        i += 1
    parts.append("".join(cur))
    return parts


def parse_template(text, start):
    end = find_matching(text, start)
    if end is None:
        return None, None, start
    body = text[start + 2:end - 2]
    parts = split_params(body)
    name = parts[0].strip()
    named, pos = {}, []
    for p in parts[1:]:
        m = re.match(r"^\s*([^=|{}\[\]]+?)\s*=(.*)$", p, re.S)
        if m:
            named[m.group(1).strip().lower()] = m.group(2).strip()
        else:
            pos.append(p.strip())
    return name, (named, pos), end


def strip_refs(s):
    s = re.sub(r"<!--.*?-->", "", s, flags=re.S)
    s = re.sub(r"<ref[^>/]*/>", "", s, flags=re.S | re.I)
    s = re.sub(r"<ref[^>]*>.*?</ref>", "", s, flags=re.S | re.I)
    return s


def _tpl_text(name, args):
    n = name.strip().lower().replace("_", " ")
    pos = [a for a in args if not re.match(r"^\s*[A-Za-z_ ]+=", a)]
    if n in ("nowrap", "nobr", "nobreak", "formatnum", "abbr", "small", "nts", "numero", "val", "fmtnum"):
        return pos[0] if pos else ""
    if n.startswith("formatnum:") or n.startswith("#formatnum:"):
        return name.split(":", 1)[1] + (("|" + "|".join(args)) if args else "")
    if n in ("circa", "c.", "c", "ca", "ca.", "circa."):
        return "c. " + (pos[0] if pos else "")
    if n in ("bce", "bc", "bce.", "b.c."):
        return (pos[0] + " BC") if pos else " BC"
    if n in ("ce", "ad", "a.d."):
        return "AD " + (pos[0] if pos else "")
    if n in ("start date", "start-date", "startdate", "start date and age", "birth date", "date"):
        return pos[0] if pos else ""
    if n in ("br", "break", "-"):
        return ", "
    if n in ("plainlist", "flatlist", "unbulleted list", "ubl", "hlist", "plain list", "bulleted list",
             "ordered list", "collapsible list"):
        return ", ".join(a for a in pos if a)
    if n in ("convert", "cvt", "conv"):
        return " ".join(pos[:2])
    if n in ("ordinal", "ord"):
        return pos[0] if pos else ""
    return ""


def resolve_templates(s):
    for _ in range(200):
        m = re.search(r"\{\{([^{}]*)\}\}", s)
        if not m:
            break
        parts = [p.strip() for p in m.group(1).split("|")]
        s = s[:m.start()] + _tpl_text(parts[0], parts[1:]) + s[m.end():]
    return s


def plain(s):
    """Wikitext fragment -> plain text."""
    s = strip_refs(s)
    s = re.sub(r"\[\[(?:File|Image|Category):[^\]]*\]\]", "", s, flags=re.I)
    s = re.sub(r"\[\[[^\]|]*\|([^\]]*)\]\]", r"\1", s)
    s = re.sub(r"\[\[([^\]]*)\]\]", r"\1", s)
    s = resolve_templates(s)
    s = re.sub(r"<br\s*/?>", ", ", s, flags=re.I)
    s = re.sub(r"<[^>]+>", "", s)
    s = re.sub(r"\[\[(?:File|Image|Category):[^\]]*\]\]", "", s, flags=re.I)
    s = re.sub(r"\[\[[^\]|]*\|([^\]]*)\]\]", r"\1", s)
    s = re.sub(r"\[\[([^\]]*)\]\]", r"\1", s)
    s = re.sub(r"\[(?:https?:)?//\S+\s+([^\]]*)\]", r"\1", s)
    s = re.sub(r"\[(?:https?:)?//\S+\]", "", s)
    s = s.replace("'''", "").replace("''", "")
    s = html.unescape(s).replace("\xa0", " ")
    s = re.sub(r"\s*,\s*(,\s*)+", ", ", s)
    s = re.sub(r"\s+", " ", s).strip(" ,;")
    return s


UNIT_TO_SQMI = {"km2": 0.386102159, "km²": 0.386102159, "sqmi": 1.0, "sq mi": 1.0, "mi2": 1.0, "mi²": 1.0,
                "ha": 0.00386102159, "acre": 0.0015625, "acres": 0.0015625, "m2": 3.86102159e-7,
                "sqkm": 0.386102159, "sq km": 0.386102159, "sqft": 3.587e-8}
UNIT_TO_FT = {"m": 3.280839895, "ft": 1.0, "km": 3280.839895, "mi": 5280.0}
NUM_RE = r"-?\d[\d,]*(?:\.\d+)?"


def to_float(s):
    try:
        return float(s.replace(",", ""))
    except ValueError:
        return None


def parse_quantity(raw, default_unit, table):
    """Return value in canonical units (sq mi or ft) or None."""
    raw = strip_refs(raw)
    m = re.search(r"\{\{\s*(?:convert|cvt|conv)\s*\|([^{}|]*)\|([^{}|]*)", raw, re.I)
    if m:
        v = to_float(re.sub(r"[^\d,.\-]", "", m.group(1)) or "x")
        u = m.group(2).strip().lower()
        if v is not None and u in table:
            return v * table[u]
    txt = plain(raw)
    m = re.search(NUM_RE, txt)
    if not m:
        return None
    v = to_float(m.group(0))
    if v is None:
        return None
    after = txt[m.end():].lower()
    if after.strip().startswith("million"):
        v *= 1e6
    unit = default_unit
    for u in sorted(table, key=len, reverse=True):
        if re.match(r"\s*" + re.escape(u) + r"\b", after):
            unit = u
            break
    return v * table[unit]


def parse_population(raw):
    txt = plain(raw)
    m = re.search(r"\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?", txt)
    if not m:
        return None
    v = to_float(m.group(0))
    if re.match(r"\s*million", txt[m.end():], re.I):
        v *= 1e6
    return int(round(v))


def parse_year(raw):
    txt = plain(raw)
    m = re.findall(r"\b(1[0-9]{3}|20[0-9]{2})\b", txt)
    return m[-1] if m else None


def norm_rank(t, place):
    t = re.sub(r"\s+,", ",", t)
    t = re.sub(r"\s{2,}", " ", t).strip(" ,;")
    m = re.match(r"^(?:U\.?S\.?|US)\s*:\s*(\d+\w{2})[,;\s]*(?:[A-Z]{2})\s*:\s*(\d+\w{2})$", t)
    if m:
        return f"{m.group(2)} in {place}, {m.group(1)} in the U.S."
    m = re.match(r"^(?:U\.?S\.?|US)\s*:\s*(\d+\w{2})$", t)
    if m:
        return f"{m.group(1)} in the U.S."
    m = re.match(r"^(\d+\w{2}),?\s*U\.S\.$", t)
    if m:
        return f"{m.group(1)} in the U.S."
    if re.fullmatch(r"\d+(?:st|nd|rd|th)", t):
        return f"{t} in {place}"
    return t


def fmt_int(n):
    return f"{int(round(n)):,}"


def fmt_area(sqmi):
    if sqmi >= 10:
        return f"{fmt_int(sqmi)} sq mi"
    if sqmi >= 1:
        return f"{sqmi:.1f} sq mi".replace(".0 ", " ")
    return f"{sqmi:.2f} sq mi"


def parse_founded(raw):
    txt = plain(raw)
    if not txt:
        return None
    c = "c. " if re.search(r"(?i)(?<!\w)(c\.|ca\.|circa|approximately|around)(?!\w)|(?<!\w)c\s", txt) else ""
    m = re.search(r"(\d{1,2})(?:st|nd|rd|th)[ -]century(?:\s*(BC|BCE|AD|CE))?", txt, re.I)
    if m:
        suf = (" " + m.group(2).upper().replace("BCE", "BC").replace("CE", "AD")) if m.group(2) else ""
        return f"{c}{m.group(1)}{_ord(m.group(1))} century{suf}".strip()
    m = re.search(r"\b(\d{1,4})\s*(BC|BCE|B\.C\.)", txt, re.I)
    if m:
        return f"{c}{m.group(1)} BC"
    m = re.search(r"\b(\d{3,4})s\b", txt)
    if m:
        return f"{c}{m.group(1)}s"
    m = re.search(r"\b(?:AD|CE)\s*(\d{1,4})\b|\b(\d{1,4})\s*(?:AD|CE)\b", txt)
    if m:
        n = m.group(1) or m.group(2)
        return f"{c}AD {n}" if int(n) < 100 else f"{c}{n}"
    m = re.findall(r"\b(\d{3,4})\b", txt)
    if m:
        full = re.search(r"\d{1,2}\s+\w+\s+\d{4}|\w+\s+\d{1,2},?\s+\d{4}", txt)
        return m[-1] if full else f"{c}{m[0]}"
    return None


def _ord(n):
    n = int(n)
    if 10 <= n % 100 <= 20:
        return "th"
    return {1: "st", 2: "nd", 3: "rd"}.get(n % 10, "th")


# --------------------------------------------------------------------------
# Infobox
# --------------------------------------------------------------------------
def get_infobox(wikitext):
    for m in re.finditer(r"\{\{\s*infobox\s+([^|{}\n]+)", wikitext, re.I):
        name, data, end = parse_template(wikitext, m.start())
        if name:
            return name, data[0], end
    return None, {}, 0


def file_names_in(value):
    """Ordered image file names inside an infobox value (File:/Image: links or bare names or templates)."""
    out = []
    value = strip_refs(value)

    def add(n):
        n = n.strip().strip("[]")
        n = re.sub(r"^(?:File|Image|Archivo|Fichier):", "", n, flags=re.I).strip()
        n = n.split("|")[0].strip()
        if IMG_EXT.search(n) and n not in out:
            out.append(n)

    for m in re.finditer(r"\[\[\s*(?:File|Image):([^\]|]+)", value, re.I):
        add(m.group(1))
    pos = value.find("{{")
    if pos >= 0:
        name, data, end = parse_template(value, pos)
        if name:
            named, posargs = data
            # photomontage / multiple image: take params in numeric order
            def sk(k):
                mm = re.match(r"^(photo|image)(\d*)([a-z]?)$", k)
                if mm:
                    return (0, int(mm.group(2) or 0), mm.group(3))
                return (1, 0, k)
            for k in sorted(named, key=sk):
                if re.match(r"^(photo|image|img)\d*[a-z]?$", k):
                    add(named[k])
            for p in posargs:
                add(p)
    if not out:
        add(value)
    return out


def article_files(wikitext, after):
    """Image files used in the article body after the infobox, in order."""
    out = []
    for m in re.finditer(r"(?i)(?:\[\[\s*(?:File|Image):|\|\s*(?:image\d*|photo\d*[a-z]?)\s*=\s*|<gallery[^>]*>\s*(?:File:|Image:)?|\n\s*(?:File|Image):)"
                         r"\s*([^\]|\n=]+?\.(?:jpe?g|png|tiff?|webp))", wikitext[after:]):
        n = m.group(1).strip()
        n = re.sub(r"^(?:File|Image):", "", n, flags=re.I)
        if n not in out:
            out.append(n)
        if len(out) >= 14:
            break
    return out


def pick(params, names):
    for n in names:
        v = params.get(n)
        if v is not None and plain(v):
            return n, v
    return None, None


def infobox_stats(params):
    st = {}
    # Founded
    cands = []
    keys = set(params)
    for k in sorted(keys):
        m = re.match(r"^established_title(\d*)$", k)
        if m:
            idx = m.group(1)
            d = params.get("established_date" + idx)
            if d is not None:
                cands.append((plain(params[k]).lower(), d))
    for k in ("founded", "founded_date", "established", "settled", "established_date_1"):
        if params.get(k) and plain(params[k]):
            cands.append(("founded", params[k]))
    # country-style events
    for k in sorted(keys):
        m = re.match(r"^established_event(\d+)$", k)
        if m and params.get("established_date" + m.group(1)):
            cands.append((plain(params[k]).lower(), params["established_date" + m.group(1)]))
    if params.get("established_date") and not plain(params.get("established_title", "")) \
            and not any(t == "" for t, _ in cands):
        cands.append(("", params["established_date"]))
    founded = None
    ftitle = ""
    for pat in (r"found", r"settle", r"establish", r"plat|laid out|named", r"^$"):
        for t, d in cands:
            if re.search(pat, t) and not re.search(r"incorporat|chart|statehood|capital|city status|independen", t):
                f = parse_founded(d)
                if f:
                    founded, ftitle = f, t
                    break
        if founded:
            break
    if founded:
        st["Founded"] = (founded, "infobox:" + ftitle)
    # Area
    for k, unit, tab in (("area_total_sq_mi", "sqmi", UNIT_TO_SQMI), ("area_total_km2", "km2", UNIT_TO_SQMI),
                         ("area_total_ha", "ha", UNIT_TO_SQMI), ("area_total_acre", "acre", UNIT_TO_SQMI),
                         ("area_city_sq_mi", "sqmi", UNIT_TO_SQMI), ("area_city_km2", "km2", UNIT_TO_SQMI),
                         ("area_land_sq_mi", "sqmi", UNIT_TO_SQMI), ("area_land_km2", "km2", UNIT_TO_SQMI),
                         ("area_sq_mi", "sqmi", UNIT_TO_SQMI), ("area_km2", "km2", UNIT_TO_SQMI),
                         ("area_total", "km2", UNIT_TO_SQMI)):
        if params.get(k):
            v = parse_quantity(params[k], unit, tab)
            if v:
                st["Area"] = (v, "infobox:" + k)
                break
    # Population
    for k, ky in (("population_total", "population_as_of"), ("population_estimate", "population_estimate_year"),
                  ("population_est", "pop_est_as_of"), ("population_census", "population_census_year"),
                  ("population", "population_as_of")):
        if params.get(k):
            v = parse_population(params[k])
            if v and v > 0:
                y = parse_year(params.get(ky, "") or "")
                if not y:
                    y = parse_year(params.get("population_footnotes", "") or "")
                st["Population"] = ((v, y), "infobox:" + k)
                break
    # Elevation
    for k, unit in (("elevation_ft", "ft"), ("elevation_m", "m")):
        if params.get(k):
            t = plain(params[k])
            rm = re.match(r"^\s*(-?\d[\d,]*(?:\.\d+)?)\s*[\u2013\u2014-]\s*(-?\d[\d,]*(?:\.\d+)?)\s*(?:m|ft)?\s*$", t)
            if rm and "{{" not in params[k]:
                f = UNIT_TO_FT[unit]
                st["Elevation"] = ((to_float(rm.group(1)) * f, to_float(rm.group(2)) * f), "infobox:" + k)
                break
            v = parse_quantity(params[k], unit, UNIT_TO_FT)
            if v is not None:
                st["Elevation"] = (v, "infobox:" + k)
                break
    # Rank
    for k in ("population_rank", "pop_rank"):
        if params.get(k):
            t = plain(params[k])
            if t and re.search(r"\d", t) and not re.search(r"[{}\[\]|]", t) and len(t) < 110:
                t = re.sub(r"^\s*(?:rank(?:ing)?|ranked)\s*[:\-]?\s*", "", t, flags=re.I)
                st["Rank"] = (t, "infobox:" + k)
                break
    return st


# --------------------------------------------------------------------------
# Wikidata fallback
# --------------------------------------------------------------------------
def wd_entities(ids):
    out = {}
    ids = sorted(set(i for i in ids if i))
    for i in range(0, len(ids), 20):
        d = api_json(WD_API, {"action": "wbgetentities", "ids": "|".join(ids[i:i + 20]), "props": "claims",
                              "format": "json"}, "wd")
        out.update(d.get("entities", {}))
    return out


def wd_best(claims, prop, tkey="P585"):
    cl = claims.get(prop, [])
    if not cl:
        return None
    def key(c):
        rank = {"preferred": 2, "normal": 1, "deprecated": -1}.get(c.get("rank"), 0)
        t = ""
        for q in c.get("qualifiers", {}).get(tkey, []):
            t = q.get("datavalue", {}).get("value", {}).get("time", "")
        return (rank, t)
    cl = [c for c in cl if c.get("rank") != "deprecated" and c.get("mainsnak", {}).get("datavalue")]
    if not cl:
        return None
    return sorted(cl, key=key)[-1]


def wd_stats(ent):
    st = {}
    claims = ent.get("claims", {}) if ent else {}
    c = wd_best(claims, "P2046")
    if c:
        v = c["mainsnak"]["datavalue"]["value"]
        unit = v.get("unit", "").rsplit("/", 1)[-1]
        amt = float(v["amount"])
        f = {"Q712226": 0.386102159, "Q232291": 1.0, "Q35852": 0.00386102159, "Q25343": 3.86102159e-7}.get(unit)
        if f:
            st["Area"] = (amt * f, "wikidata")
    c = wd_best(claims, "P1082")
    if c:
        v = c["mainsnak"]["datavalue"]["value"]
        year = None
        for q in c.get("qualifiers", {}).get("P585", []):
            t = q.get("datavalue", {}).get("value", {}).get("time", "")
            m = re.match(r"\+?(\d{4})", t)
            if m:
                year = m.group(1)
        amt = int(float(v["amount"]))
        if amt > 0:
            st["Population"] = ((amt, year), "wikidata")
    c = wd_best(claims, "P2044")
    if c:
        v = c["mainsnak"]["datavalue"]["value"]
        unit = v.get("unit", "").rsplit("/", 1)[-1]
        f = {"Q11573": 3.280839895, "Q3710": 1.0}.get(unit)
        if f:
            st["Elevation"] = (float(v["amount"]) * f, "wikidata")
    cl = [x for x in claims.get("P571", []) if x.get("mainsnak", {}).get("datavalue")]
    if cl:
        v = cl[0]["mainsnak"]["datavalue"]["value"]
        m = re.match(r"([+-])(\d+)-", v["time"])
        if m and v.get("precision", 0) >= 9:
            yr = int(m.group(2))
            circa = any(q.get("datavalue", {}).get("value", {}).get("id") == "Q5727902"
                        for q in cl[0].get("qualifiers", {}).get("P1480", []))
            label = f"{yr} BC" if m.group(1) == "-" else (f"AD {yr}" if yr < 100 else str(yr))
            st["Founded"] = (("c. " if circa else "") + label, "wikidata")
    return st


# --------------------------------------------------------------------------
# Commons metadata
# --------------------------------------------------------------------------
FREE_OK = re.compile(r"(?i)^(cc0|cc[- ]?by|cc[- ]zero|public domain|pd\b|pd-|gfdl|attribution|"
                     r"copyrighted free use|free art|ogl|open government|fal\b|no restrictions|"
                     r"gnu free|licence ouverte|german federal|united states government|"
                     r"u\.s\. government|work of the u)")
FREE_BAD = re.compile(r"(?i)(-nc|nc-|\bnd\b|-nd|non-?free|fair use|all rights|copyrighted\b(?! free)|no derivatives)")


def is_free(lic, meta):
    if not lic:
        return False
    if (meta.get("NonFree", {}).get("value", "") or "").lower() == "true":
        return False
    if FREE_BAD.search(lic):
        return False
    return bool(FREE_OK.search(lic.strip()))


def strip_html(s):
    s = re.sub(r"<[^>]+>", "", s or "")
    return re.sub(r"\s+", " ", html.unescape(s)).strip()


_II_CACHE = os.path.join(CACHE_DIR, "imageinfo_by_file.json")


def imageinfo(files):
    """Commons imageinfo (+extmetadata) per file name; cached per file so reruns only fetch new names."""
    try:
        store = json.load(open(_II_CACHE, encoding="utf-8"))
    except (OSError, ValueError):
        store = {}
    todo = sorted(f for f in set(files) if f not in store)
    for i in range(0, len(todo), 40):
        batch = todo[i:i + 40]
        d = api_json(API, {"action": "query", "format": "json", "formatversion": "2", "prop": "imageinfo",
                           "iiprop": "url|size|mime|extmetadata|user", "iiurlwidth": str(MAX_SIDE),
                           "titles": "|".join("File:" + f for f in batch)}, "ii")
        norm = {}
        for n in d.get("query", {}).get("normalized", []):
            norm[n["to"]] = n["from"]
        got = {}
        for p in d.get("query", {}).get("pages", []):
            ii = (p.get("imageinfo") or [None])[0]
            frm = norm.get(p["title"], p["title"])
            got[frm[5:] if frm.startswith("File:") else frm] = [p["title"], ii] if ii else None
        for f in batch:
            store[f] = got.get(f)
        os.makedirs(CACHE_DIR, exist_ok=True)
        with open(_II_CACHE, "w", encoding="utf-8") as fh:
            json.dump(store, fh, ensure_ascii=False)
    return {f: tuple(store[f]) for f in set(files) if store.get(f)}


# --------------------------------------------------------------------------
# Main
# --------------------------------------------------------------------------
def slugify(place):
    s = unicodedata.normalize("NFKD", place).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "_", s).strip("_")


def load_entries():
    ents = []
    for f in FILES:
        kind = "us" if f.startswith("us") else "world"
        for c in json.load(open(os.path.join(CAP_DIR, f + ".json"), encoding="utf-8")):
            ents.append({"kind": kind, "place": c["place"], "capital": c["capital"],
                         "key": f"{kind}:{c['place']}"})
    for e in ents:
        t = (US_TITLES if e["kind"] == "us" else WORLD_TITLES)[e["place"]]
        e["title"] = TITLE_OVERRIDE.get(e["key"], t)
        e["slug"] = f"{e['kind']}_{slugify(e['place'])}"
    return ents


def fetch_pages(ents):
    pages = {}
    titles = sorted({e["title"] for e in ents})
    for i in range(0, len(titles), 10):
        batch = titles[i:i + 10]
        d = api_json(API, {"action": "query", "format": "json", "formatversion": "2", "redirects": "1",
                           "prop": "revisions|pageprops|pageimages", "rvprop": "content", "rvslots": "main",
                           "rvsection": "0",
                           "piprop": "name", "ppprop": "wikibase_item|disambiguation",
                           "titles": "|".join(batch)}, "pages")
        q = d["query"]
        mapping = {t: t for t in batch}
        for key in ("normalized", "redirects"):
            for r in q.get(key, []):
                for k, v in list(mapping.items()):
                    if v == r["from"]:
                        mapping[k] = r["to"]
        byt = {p["title"]: p for p in q["pages"]}
        for t in batch:
            p = byt.get(mapping[t])
            pages[t] = p
    return pages


def page_images(title):
    """All File: names used on an article (fallback candidates)."""
    out = []
    params = {"action": "query", "format": "json", "formatversion": "2", "prop": "images", "imlimit": "max",
              "titles": title}
    while True:
        d = api_json(API, params, "imgs")
        for p in d["query"]["pages"]:
            for im in p.get("images", []):
                n = im["title"][5:]
                if n not in out:
                    out.append(n)
        if "continue" not in d:
            break
        params = dict(params, **d["continue"])
    return [n for n in out if IMG_EXT.search(n) and not BAD_NAME.search(n)
            and not re.search(r"(?i)commons-logo|wikimedia|edit-clear|question_book|ambox|padlock|disambig", n)]


def choose_image(e, info, report):
    key = e["key"]
    for attempt in (0, 1):
        cl = list(e["cands"])
        if attempt == 1:
            extra = [n for n in page_images(e["wikiTitle"]) if n not in cl][:12]
            info.update(imageinfo([n for n in extra if n not in info]))
            cl = extra
        for f in cl:
            rec = info.get(f)
            if not rec:
                continue
            title, ii = rec
            meta = ii.get("extmetadata", {})
            lic = strip_html((meta.get("LicenseShortName") or {}).get("value", ""))
            if ii.get("mime") not in ("image/jpeg", "image/png", "image/webp", "image/tiff"):
                continue
            if max(ii.get("width", 0), ii.get("height", 0)) < 640:
                continue
            if not is_free(lic, meta):
                report.append(f"{key}: skipped non-free/unknown license '{lic}' {f}")
                continue
            return (f, title, ii, meta, lic)
    return None


def main():
    os.makedirs(CACHE_DIR, exist_ok=True)
    os.makedirs(IMG_DIR, exist_ok=True)
    ents = load_entries()
    assert len(ents) == 247, len(ents)
    pages = fetch_pages(ents)
    wd = wd_entities([(p or {}).get("pageprops", {}).get("wikibase_item") for p in pages.values()])
    log = []
    cand_files = {}
    info = {}
    for e in ents:
        p = pages.get(e["title"])
        if not p or "revisions" not in p:
            log.append(f"MISSING PAGE {e['key']} {e['title']}")
            e["page"] = None
            continue
        pp = p.get("pageprops", {})
        if "disambiguation" in pp:
            log.append(f"DISAMBIG {e['key']} {e['title']}")
        text = p["revisions"][0]["slots"]["main"]["content"]
        e["page"] = p
        e["wikiTitle"] = p["title"]
        e["qid"] = pp.get("wikibase_item")
        iname, params, iend = get_infobox(text)
        e["infobox"] = iname
        # verification: place + capital mention in the lead
        lead = plain(text[:6000]).lower() if iname is None else plain(text[iend:iend + 6000]).lower()
        shortdesc = re.search(r"\{\{short description\|([^}]*)\}\}", text, re.I)
        e["verify"] = {"short": shortdesc.group(1) if shortdesc else "",
                       "placeInLead": e["place"].lower() in (lead + " " + (shortdesc.group(1).lower() if shortdesc else "")),
                       "capitalWord": "capital" in lead[:3000]}
        # images
        cands = []
        for k in ("image_skyline", "image", "image_name", "image1", "photo"):
            if params.get(k):
                for n in file_names_in(params[k]):
                    if n not in cands:
                        cands.append(n)
                if cands:
                    break
        if p.get("pageimage"):
            cands.append(p["pageimage"].replace("_", " "))
        cands += article_files(text, iend)
        seen = []
        for n in cands:
            n = n.replace("_", " ")
            if n not in seen:
                seen.append(n)
        if e["key"] in IMAGE_OVERRIDE:
            seen = [IMAGE_OVERRIDE[e["key"]]] + seen
        good = [n for n in seen if not BAD_NAME.search(n.replace("_", " ")) and IMG_EXT.search(n)]
        collage = [n for n in good if COLLAGE_NAME.search(n)]
        order = [n for n in good if n not in collage] + collage
        if e["key"] in IMAGE_OVERRIDE:
            order = [IMAGE_OVERRIDE[e["key"]]] + [n for n in order if n != IMAGE_OVERRIDE[e["key"]]]
        e["cands"] = order[:8]
        cand_files[e["key"]] = e["cands"]
        st = infobox_stats(params)
        wds = wd_stats(wd.get(e["qid"])) if e["qid"] else {}
        e["stats_raw"] = {k: v for k, v in st.items()}
        for k, v in wds.items():
            if k not in st:
                st[k] = v
        e["stats"] = st
        e["infobox_params"] = {k: params[k] for k in params
                               if re.match(r"(established|population|area_total|elevation|image_skyline)", k)}
    allfiles = sorted({f for fs in cand_files.values() for f in fs})
    info = imageinfo(allfiles)

    out = {}
    report = []
    total = 0
    for e in ents:
        key = e["key"]
        if not e.get("page"):
            report.append(f"{key}: NO PAGE")
            continue
        chosen = choose_image(e, info, report)
        if not chosen:
            report.append(f"{key}: NO FREE IMAGE")
            continue
        f, title, ii, meta, lic = chosen
        author = strip_html((meta.get("Artist") or {}).get("value", "")) or \
            strip_html((meta.get("Attribution") or {}).get("value", "")) or \
            strip_html((meta.get("Credit") or {}).get("value", "")) or \
            (f"{ii['user']} (Wikimedia Commons uploader)" if ii.get("user") else "Unknown author")
        m_lic = re.fullmatch(r"(?i)cc-by(-sa)?-(\d\.\d)", lic)
        if m_lic:
            lic = f"CC BY{'-SA' if m_lic.group(1) else ''} {m_lic.group(2)}"
        if len(author) > 160:
            author = author[:157].rstrip() + "..."
        url = ii.get("thumburl") if ii.get("width", 0) > MAX_SIDE and ii.get("thumburl") else ii["url"]
        raw = http_get(url, "img", IMG_SLEEP, binary=True)
        im = Image.open(io.BytesIO(raw))
        im.load()
        avif, data, _qa, _qw = encode_city_photo(im, CROP_VBIAS.get(key, 0.5), CROP_HBIAS.get(key, 0.5))
        rel = f"assets/images/city_{e['slug']}.webp"
        rel_avif = f"assets/images/city_{e['slug']}.avif"
        with open(os.path.join(GAMES, rel), "wb") as fh:
            fh.write(data)
        with open(os.path.join(GAMES, rel_avif), "wb") as fh:
            fh.write(avif)
        total += len(data)
        if len(data) > WEBP_CAP or len(avif) > AVIF_CAP:
            report.append(f"{key}: image over cap (webp {len(data)//1024} KB, avif {len(avif)//1024} KB)")

        # stats -> output
        stats = []
        st = e["stats"]
        if "Founded" in st:
            stats.append({"label": "Founded", "value": st["Founded"][0]})
        if "Area" in st:
            if 0.1 <= st["Area"][0] <= 5000:
                stats.append({"label": "Area", "value": fmt_area(st["Area"][0])})
            else:
                report.append(f"{key}: area {st['Area'][0]:.0f} sq mi outside 0.1-5000, dropped")
        if "Population" in st:
            (n, y), _src = st["Population"]
            stats.append({"label": "Population", "value": f"{fmt_int(n)} ({y})" if y else fmt_int(n)})
        if "Elevation" in st:
            ev = st["Elevation"][0]
            if isinstance(ev, tuple):
                stats.append({"label": "Elevation", "value": f"{fmt_int(ev[0])}\u2013{fmt_int(ev[1])} ft"})
            else:
                stats.append({"label": "Elevation", "value": f"{fmt_int(ev)} ft"})
        if "Rank" in st:
            stats.append({"label": "Rank", "value": norm_rank(st["Rank"][0], e["place"])})
        ov = STAT_OVERRIDE.get(key, {})
        for lab, val in ov.items():
            stats = [s for s in stats if s["label"] != lab]
            if val is not None:
                stats.append({"label": lab, "value": val})
        order = ["Founded", "Area", "Population", "Elevation", "Rank"]
        stats.sort(key=lambda s: order.index(s["label"]))
        wt = e["wikiTitle"]
        out[key] = {
            "capital": e["capital"],
            "wikiTitle": wt,
            "wikiUrl": "https://en.wikipedia.org/wiki/" + urllib.parse.quote(wt.replace(" ", "_"), safe=",_()'!:"),
            "image": rel,
            "imageAvif": rel_avif,
            "imageAlt": IMAGE_ALT.get(key) or strip_html((meta.get("ImageDescription") or {}).get("value", ""))[:140],
            "credit": {"title": title, "author": author, "license": lic,
                       "source": ii.get("descriptionurl", "https://commons.wikimedia.org/wiki/" + title.replace(" ", "_"))},
            "stats": stats,
        }
        e["chosen_file"] = f
    with open(OUT_JSON, "w", encoding="utf-8") as fh:
        json.dump(out, fh, ensure_ascii=False, indent=1)
        fh.write("\n")
    # side report for review (cache dir, not shipped)
    dbg = {}
    for e in ents:
        if e.get("page"):
            dbg[e["key"]] = {"title": e["wikiTitle"], "qid": e.get("qid"), "infobox": e.get("infobox"),
                             "verify": e["verify"], "cands": e["cands"], "chosen": e.get("chosen_file"),
                             "sources": {k: v[1] for k, v in e["stats"].items()},
                             "params": e["infobox_params"]}
    with open(os.path.join(CACHE_DIR, "debug.json"), "w", encoding="utf-8") as fh:
        json.dump({"log": log, "report": report, "entries": dbg}, fh, ensure_ascii=False, indent=1)
    print(f"{len(out)} entries, {total/1024/1024:.1f} MB images")
    for line in log + report:
        print(line)


if __name__ == "__main__":
    main()
