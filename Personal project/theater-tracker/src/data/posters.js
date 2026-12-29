export const POSTERS = {
  "panjaa": "/posters/panjaa.jpg",
  "odyssey": "/posters/odyssey.jpg",
  "avatar": "/posters/avatar.jpg",
  "hail_mary": "/posters/hail_mary.jpg",
  "spiderman": "/posters/spiderman.jpg",
  "dune": "/posters/dune.jpg",
  "doomsday": "/posters/doomsday.jpg"
};

export const TITLE_POSTER_URL = {
  "The Raja Saab": "/posters/raja_saab.jpg",
  "Mana Shankara Vara Prasad Garu": "/posters/mana_shankara.jpg",
  "Avatar: Fire and Ash": "/posters/avatar.jpg",
  "Project Hail Mary": "/posters/hail_mary.jpg",
  "Dacoit": "/posters/dacoit.jpg",
  "Mortal Kombat II": "/posters/mortal_kombat_2.jpg",
  "Peddi": "/posters/peddi.jpg",
  "Obsession": "/posters/obsession.jpg",
  "Nagabandham: The Secret Treasure": "/posters/nagabandham.jpg",
  "Evil Dead Burn": "/posters/evil_dead_burn.jpg",
  "Lenin": "/posters/lenin.jpg",
  "The Odyssey": "/posters/odyssey.jpg",
  "Jana Nayakudu": "/posters/jana_nayakudu.jpg",
  "Spider-Man: Brand New Day": "/posters/spiderman.jpg",
  "Vishwanath and Sons (Telugu)": "/posters/vishwanath_sons.jpg",
  "Irumudi": "/posters/irumudi.jpg",
  "Toxic: A Fairy Tale for Grown-ups": "/posters/toxic.jpg",
  "Panjaa (2011)": "/posters/panjaa.jpg",
  "Bethlehem Kudumba Unit": "/posters/bethlehem.jpg",
  "Sardar 2": "/posters/sardar_2.jpg",
  "The Paradise": "/posters/the_paradise.jpg",
  "Heart of the Beast": "/posters/heart_of_beast.jpg",
  "Jailer 2": "/posters/jailer_2.jpg",
  "Street Fighter": "/posters/street_fighter.jpg",
  "418": "/posters/film_418.jpg",
  "Ranabaali": "/posters/ranabaali.jpg",
  "Aadarsha Kutumbam House No: 47 (AK 47)": "/posters/ak_47.jpg",
  "Premada Oorali": "/posters/premada_oorali.jpg",
  "Ramayana (Kannada)": "/posters/ramayana.jpg",
  "Scene": "/posters/scene.jpg",
  "ENE Repeat": "/posters/ene_repeat.jpg",
  "O.M: Operation Mole": "/posters/om_mole.jpg",
  "AOT - Aakasamlo Oka Tara": "/posters/aot.jpg",
  "Vrushakarma": "/posters/vrushakarma.jpg",
  "Dune: Part Three": "/posters/dune.jpg",
  "Avengers: Doomsday": "/posters/doomsday.jpg",
  "Dada": "/posters/dada.jpg"
};

export function getPosterForVisit(visit) {
  if (visit?.custom_poster) return visit.custom_poster;
  return TITLE_POSTER_URL[visit?.movie_title] || null;
}
