// Demo content for seed.mjs. Prices and offers are in Egyptian pounds.
// Change freely: a member is identified by email, a listing by its seller and title.
export const MEMBERS = [
  ['nadia', 'Nadia Haddad', 'Zamalek, Cairo', 'Collects ceramics and film cameras.'],
  ['omar', 'Omar Fathy', 'Maadi, Cairo', 'Audio gear, mostly restored by hand.'],
  ['salma', 'Salma Nasser', 'Heliopolis, Cairo', 'Books, prints and the odd lamp.'],
  ['karim', 'Karim Adel', 'Dokki, Giza', 'Watches and workshop tools.'],
  ['farida', 'Farida Mansour', 'Nasr City, Cairo', 'Moving flat, selling furniture.'],
  ['youssef', 'Youssef Samir', 'Smouha, Alexandria', 'Weekend photographer.'],
  ['mariam', 'Mariam Sherif', 'New Cairo', 'Pottery student.'],
  ['hassan', 'Hassan Ibrahim', 'Mohandessin, Giza', 'Vinyl and turntables.'],
  ['laila', 'Laila Mostafa', 'Sheikh Zayed, Giza', 'Interior designer clearing samples.'],
  ['tarek', 'Tarek Zaki', 'Sidi Gaber, Alexandria', 'Engineering books and drafting tools.'],
  ['dina', 'Dina Kamal', 'Rehab City, Cairo', 'Buys second-hand first.'],
  ['ahmed', 'Ahmed Lotfy', 'Garden City, Cairo', 'Old things in good order.'],
];

// [title, price, condition, featured, picture search, summary]
export const LISTINGS = {
  'Cameras & Optics': [
    ['Canon AE-1 Program with 50mm f/1.8', 7500, 'Very Good', true, 'Canon AE-1 Program camera', 'Meter and shutter work. New light seals.'],
    ['Nikon FM2 Body, Black', 14500, 'Good', false, 'Nikon FM2 camera', 'Mechanical body, some brassing on the corners.'],
    ['Olympus Trip 35 Compact', 3200, 'Very Good', false, 'Olympus Trip 35', 'Selenium meter responds well. Test roll shot.'],
    ['Yashica Mat 124G Medium Format', 16000, 'Good', true, 'Yashica Mat 124G', 'Twin lens reflex, clear viewing screen.'],
    ['Polaroid SX-70 Folding Camera', 9800, 'Fair', false, 'Polaroid SX-70 camera', 'Opens and ejects. Leather needs care.'],
    ['Celestron 8x42 Binoculars', 4200, 'Like New', false, 'binoculars 8x42', 'Used on two trips, with case.'],
    ['Manfrotto Aluminium Tripod', 2800, 'Good', false, 'Manfrotto tripod', 'Three sections, quick release plate included.'],
  ],
  'Furniture & Objects': [
    ['Solid Beech Bentwood Chair', 2600, 'Very Good', false, 'bentwood chair', 'Sturdy joints, light wear on the seat.'],
    ['Mid-century Teak Sideboard', 18500, 'Good', true, 'teak sideboard', 'Two doors and three drawers. Buyer arranges transport.'],
    ['Brass Desk Lamp', 1900, 'Very Good', false, 'brass desk lamp', 'Rewired last year.'],
    ['Oak Drafting Stool', 1600, 'Good', false, 'wooden stool', 'Height adjusts on a steel screw.'],
    ['Round Rattan Coffee Table', 2200, 'Like New', false, 'rattan table', 'Indoor use only.'],
    ['Walnut Wall Shelf Set', 1400, 'New / Unused', false, 'wooden wall shelf', 'Three shelves with fittings.'],
    ['Leather Reading Armchair', 9500, 'Good', true, 'leather armchair', 'Comfortable, patina on the arms.'],
  ],
  'Audio & Hi-Fi': [
    ['Technics SL-1200 MK2 Turntable', 32000, 'Very Good', true, 'Technics SL-1200 turntable', 'Stable speed, new stylus.'],
    ['Marantz Stereo Receiver', 12500, 'Good', false, 'Marantz receiver', 'All inputs tested. One lamp is out.'],
    ['Wharfedale Bookshelf Speakers, Pair', 5400, 'Very Good', false, 'bookshelf loudspeakers', 'No tears in the cones.'],
    ['Sennheiser HD 600 Headphones', 8900, 'Like New', false, 'Sennheiser HD 600', 'New pads, original cable.'],
    ['Sony Walkman Cassette Player', 2400, 'Fair', false, 'Sony Walkman cassette player', 'Plays, new belt fitted.'],
    ['Akai Reel to Reel Tape Deck', 11000, 'Fair', false, 'Akai reel to reel tape recorder', 'Powers up, needs a service.'],
    ['Crosley Portable Record Player', 1800, 'Good', false, 'portable record player', 'Good first player.'],
  ],
  'Books & Print': [
    ['Naguib Mahfouz Novels, Arabic Set of 6', 650, 'Good', false, 'stack of books', 'Paperbacks, a few pencil notes.'],
    ['Architecture Monographs Lot', 1800, 'Very Good', true, 'architecture books shelf', 'Five hardbacks with dust jackets.'],
    ['Introduction to Algorithms Textbook', 900, 'Good', false, 'textbook on desk', 'Highlighted in the first chapters only.'],
    ['Framed Vintage Map of Cairo', 1500, 'Very Good', false, 'old map of Cairo', 'Reproduction print, wooden frame.'],
    ['Film Photography Handbooks, Set of 3', 550, 'Good', false, 'photography books', 'Darkroom and exposure basics.'],
    ['Exhibition Poster Collection', 800, 'Like New', false, 'exhibition posters', 'Eight posters, stored flat.'],
    ['Oxford Dictionary, Two Volumes', 700, 'Good', false, 'dictionary books', 'Bindings are firm.'],
  ],
  'Ceramics': [
    ['Stoneware Tea Set, 5 Pieces', 1400, 'Like New', true, 'stoneware tea set', 'Wheel thrown, no chips.'],
    ['Blue Glazed Serving Bowl', 450, 'New / Unused', false, 'blue glazed ceramic bowl', 'Handmade, food safe glaze.'],
    ['Terracotta Planters, Set of 4', 380, 'Good', false, 'terracotta flower pots', 'Some mineral marks outside.'],
    ['Hand-painted Ceramic Plates, Set of 6', 1100, 'Very Good', false, 'hand painted ceramic plate', 'Used a few times for guests.'],
    ['Tall Ceramic Floor Vase', 950, 'Very Good', false, 'ceramic vase', 'About 50 cm high.'],
    ['Espresso Cups with Saucers, Set of 4', 520, 'Like New', false, 'espresso cups ceramic', 'Matte finish.'],
  ],
  'Watches & Tools': [
    ['Seiko 5 Automatic Wristwatch', 4800, 'Very Good', true, 'Seiko 5 watch', 'Keeps good time, steel bracelet.'],
    ['Casio Digital Watch', 700, 'Like New', false, 'Casio digital watch', 'New battery.'],
    ['Manual Wind Field Watch', 3600, 'Good', false, 'vintage wristwatch', 'Light scratches on the glass.'],
    ['Bosch Cordless Drill Kit', 3900, 'Very Good', false, 'Bosch cordless drill', 'Two batteries and charger.'],
    ['Stanley Hand Plane', 1300, 'Good', false, 'Stanley hand plane', 'Blade sharpened.'],
    ['Drafting Compass Set in Case', 600, 'Very Good', false, 'drafting compass set', 'Complete, brass and steel.'],
  ],
};

// [buyer, listing number counted from 0 in the order above, offer in EGP, final state]
export const OFFERS = [
  ['youssef', 0, 7000, 'completed'], ['hassan', 14, 30000, 'completed'], ['mariam', 28, 1250, 'completed'],
  ['dina', 34, 4500, 'completed'], ['tarek', 23, 800, 'completed'], ['laila', 7, 2400, 'completed'],
  ['nadia', 3, 15000, 'accepted'], ['ahmed', 8, 17000, 'accepted'], ['karim', 17, 8200, 'accepted'],
  ['salma', 36, 3500, 'accepted'], ['farida', 29, 400, 'accepted'], ['omar', 22, 1600, 'accepted'],
  ['dina', 1, 13000, 'pending'], ['mariam', 1, 13500, 'pending'], ['tarek', 5, 3800, 'pending'],
  ['omar', 9, 1700, 'pending'], ['nadia', 13, 8500, 'pending'], ['youssef', 15, 11000, 'pending'],
  ['ahmed', 15, 11500, 'pending'], ['salma', 16, 5000, 'pending'], ['karim', 24, 1300, 'pending'],
  ['hassan', 30, 330, 'pending'], ['laila', 32, 800, 'pending'], ['farida', 35, 600, 'pending'],
  ['youssef', 37, 3400, 'pending'], ['dina', 39, 500, 'pending'],
  ['ahmed', 2, 2500, 'rejected'], ['mariam', 10, 1200, 'rejected'], ['tarek', 20, 1800, 'rejected'],
  ['hassan', 31, 800, 'withdrawn'], ['laila', 18, 1900, 'withdrawn'],
];

export const CHAT = [
  ['buyer', 'Hello, thank you for accepting. When would suit you to meet?'],
  ['seller', 'Saturday afternoon works. Is a cafe near me all right?'],
  ['buyer', 'Yes, around 4pm. I will check the item and pay in person.'],
  ['seller', 'Perfect, see you then.'],
];
export const REVIEWS = { buyer: ['Item exactly as described.', 5], seller: ['On time and easy to deal with.', 5] };
export const QUESTIONS = [
  ['Is the price negotiable?', 'A little, send an offer.'],
  ['Where can we meet?', 'Somewhere public near my area.'],
];
