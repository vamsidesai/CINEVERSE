export const POSTERS = {
  panjaa: "/api/posters/panjaa",
  odyssey: "/api/posters/odyssey",
  avatar: "/api/posters/avatar",
  hail_mary: "/api/posters/hail_mary",
  spiderman: "/api/posters/spiderman",
  dune: "/api/posters/dune",
  doomsday: "/api/posters/doomsday",
};

export const TITLE_POSTER_URL = {
  "The Raja Saab": "/api/posters/raja_saab",
  "Mana Shankara Vara Prasad Garu": "/api/posters/mana_shankara",
  "Avatar: Fire and Ash": "/api/posters/avatar",
  "Project Hail Mary": "/api/posters/hail_mary",
  "Dacoit": "/api/posters/dacoit",
  "Mortal Kombat II": "/api/posters/mortal_kombat_2",
  "Peddi": "/api/posters/peddi",
  "Obsession": "/api/posters/obsession",
  "Nagabandham: The Secret Treasure": "/api/posters/nagabandham",
  "Evil Dead Burn": "/api/posters/evil_dead_burn",
  "Lenin": "/api/posters/lenin",
  "The Odyssey": "/api/posters/odyssey",
  "Jana Nayakudu": "/api/posters/jana_nayakudu",
  "Spider-Man: Brand New Day": "/api/posters/spiderman",
  "Vishwanath and Sons (Telugu)": "/api/posters/vishwanath_sons",
  "Irumudi": "/api/posters/irumudi",
  "Toxic: A Fairy Tale for Grown-ups": "/api/posters/toxic",
  "Panjaa (2011)": "/api/posters/panjaa",
  "Bethlehem Kudumba Unit": "/api/posters/bethlehem",
  "Sardar 2": "/api/posters/sardar_2",
  "The Paradise": "/api/posters/the_paradise",
  "Heart of the Beast": "/api/posters/heart_of_beast",
  "Jailer 2": "/api/posters/jailer_2",
  "Street Fighter": "/api/posters/street_fighter",
  "418": "/api/posters/film_418",
  "Ranabaali": "/api/posters/ranabaali",
  "Aadarsha Kutumbam House No: 47 (AK 47)": "/api/posters/ak_47",
  "Premada Oorali": "/api/posters/premada_oorali",
  "Ramayana (Kannada)": "/api/posters/ramayana",
  "Scene": "/api/posters/scene",
  "ENE Repeat": "/api/posters/ene_repeat",
  "O.M: Operation Mole": "/api/posters/om_mole",
  "AOT - Aakasamlo Oka Tara": "/api/posters/aot",
  "Vrushakarma": "/api/posters/vrushakarma",
  "Dune: Part Three": "/api/posters/dune",
  "Avengers: Doomsday": "/api/posters/doomsday",
  "Dada": "/api/posters/dada",
};

export function getPosterForVisit(visit) {
  if (visit?.custom_poster) return visit.custom_poster;
  return TITLE_POSTER_URL[visit?.movie_title] || null;
}
