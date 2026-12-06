// Hand-picked "must watch" lists, as title and release year. Each title is
// matched on TMDB by name and year (within a year either way) on the device,
// so no ids need maintaining here. Edit freely: one "Title|Year" per line.
//
// Every film is in exactly one of these lists, so each list stands on its
// own. After editing, run `node tools/check-lists.mjs` from the repository
// root to catch a film that ended up in two lists.

export const parse = (text) => text.trim().split('\n').map((l) => l.trim()).filter(Boolean).map((l) => { const [t, y] = l.split('|'); return [t.trim(), Number(y)]; });

// The all-time greats: the films that show up on nearly every "best ever" list.
export const GREATS = parse(`
The Godfather|1972
The Godfather Part II|1974
Citizen Kane|1941
Casablanca|1942
Vertigo|1958
Psycho|1960
Rear Window|1954
North by Northwest|1959
2001: A Space Odyssey|1968
Lawrence of Arabia|1962
Seven Samurai|1954
Rashomon|1950
Ikiru|1952
Ran|1985
Tokyo Story|1953
Bicycle Thieves|1948
8½|1963
La Dolce Vita|1960
The 400 Blows|1959
Breathless|1960
Persona|1966
The Seventh Seal|1957
Stalker|1979
Andrei Rublev|1966
Playtime|1967
The Battle of Algiers|1966
Singin' in the Rain|1952
Some Like It Hot|1959
The Apartment|1960
Sunset Boulevard|1950
Double Indemnity|1944
The Third Man|1949
Paths of Glory|1957
12 Angry Men|1957
To Kill a Mockingbird|1962
It's a Wonderful Life|1946
The Wizard of Oz|1939
Gone with the Wind|1939
Modern Times|1936
City Lights|1931
Metropolis|1927
Sunrise: A Song of Two Humans|1927
M|1931
The Searchers|1956
The Good, the Bad and the Ugly|1966
Once Upon a Time in the West|1968
Dr. Strangelove or: How I Learned to Stop Worrying and Love the Bomb|1964
The Graduate|1967
Bonnie and Clyde|1967
Butch Cassidy and the Sundance Kid|1969
Chinatown|1974
The Exorcist|1973
One Flew Over the Cuckoo's Nest|1975
Jaws|1975
Barry Lyndon|1975
Taxi Driver|1976
Rocky|1976
Network|1976
Annie Hall|1977
Star Wars|1977
Apocalypse Now|1979
Alien|1979
The Empire Strikes Back|1980
Raging Bull|1980
The Shining|1980
Raiders of the Lost Ark|1981
Blade Runner|1982
E.T. the Extra-Terrestrial|1982
Back to the Future|1985
Aliens|1986
Die Hard|1988
My Neighbor Totoro|1988
Do the Right Thing|1989
Goodfellas|1990
Terminator 2: Judgment Day|1991
The Silence of the Lambs|1991
Schindler's List|1993
The Shawshank Redemption|1994
Pulp Fiction|1994
Forrest Gump|1994
Heat|1995
Se7en|1995
The Usual Suspects|1995
Toy Story|1995
Fargo|1996
Princess Mononoke|1997
Saving Private Ryan|1998
The Matrix|1999
Fight Club|1999
In the Mood for Love|2000
Memento|2000
Spirited Away|2001
Mulholland Drive|2001
The Lord of the Rings: The Fellowship of the Ring|2001
City of God|2002
Oldboy|2003
Eternal Sunshine of the Spotless Mind|2004
Children of Men|2006
Pan's Labyrinth|2006
There Will Be Blood|2007
No Country for Old Men|2007
The Dark Knight|2008
WALL·E|2008
Inception|2010
The Social Network|2010
A Separation|2011
Whiplash|2014
Mad Max: Fury Road|2015
Moonlight|2016
Get Out|2017
Parasite|2019
Everything Everywhere All at Once|2022
Oppenheimer|2023
`);

// Horror essentials: the acclaimed, mainstream canon. Cult horror has its own list.
export const HORROR = parse(`
Nosferatu|1922
Frankenstein|1931
Bride of Frankenstein|1935
Les Diaboliques|1955
The Birds|1963
The Haunting|1963
Rosemary's Baby|1968
Don't Look Now|1973
Carrie|1976
The Omen|1976
Halloween|1978
The Changeling|1980
The Thing|1982
Poltergeist|1982
A Nightmare on Elm Street|1984
The Fly|1986
Misery|1990
Candyman|1992
Scream|1996
Ring|1998
The Sixth Sense|1999
The Others|2001
28 Days Later|2002
Ju-on: The Grudge|2002
The Ring|2002
A Tale of Two Sisters|2003
Saw|2004
The Descent|2005
[REC]|2007
Let the Right One In|2008
Insidious|2010
The Conjuring|2013
The Babadook|2014
It Follows|2014
The Witch|2015
Train to Busan|2016
The Wailing|2016
Hereditary|2018
Midsommar|2019
Talk to Me|2023
`);

// Sci-fi essentials: the acclaimed canon beyond the all-time greats. Cult sci-fi has its own list.
export const SCIFI = parse(`
The Day the Earth Stood Still|1951
Forbidden Planet|1956
Invasion of the Body Snatchers|1956
The Time Machine|1960
Fantastic Voyage|1966
Planet of the Apes|1968
Solaris|1972
Soylent Green|1973
Close Encounters of the Third Kind|1977
The Terminator|1984
Predator|1987
The Abyss|1989
Total Recall|1990
Jurassic Park|1993
Independence Day|1996
Gattaca|1997
Contact|1997
Men in Black|1997
The Truman Show|1998
Galaxy Quest|1999
A.I. Artificial Intelligence|2001
Minority Report|2002
Serenity|2005
Moon|2009
District 9|2009
Source Code|2011
Looper|2012
Her|2013
Gravity|2013
Snowpiercer|2013
Interstellar|2014
Edge of Tomorrow|2014
Ex Machina|2015
The Martian|2015
Arrival|2016
Blade Runner 2049|2017
Annihilation|2018
Upgrade|2018
Dune|2021
Dune: Part Two|2024
`);

// Cult horror: splatter, creature features and midnight scares.
export const CULT_HORROR = parse(`
Carnival of Souls|1962
Night of the Living Dead|1968
The Wicker Man|1973
The Texas Chain Saw Massacre|1974
Black Christmas|1974
Suspiria|1977
Dawn of the Dead|1978
Phantasm|1979
Zombi 2|1979
The Evil Dead|1981
An American Werewolf in London|1981
The Beyond|1981
The Burning|1981
Basket Case|1982
Sleepaway Camp|1983
Re-Animator|1985
Fright Night|1985
The Return of the Living Dead|1985
From Beyond|1986
Evil Dead II|1987
The Lost Boys|1987
Near Dark|1987
Hellraiser|1987
Bad Taste|1987
Killer Klowns from Outer Space|1988
Pumpkinhead|1988
Night of the Demons|1988
Society|1989
Tremors|1990
Army of Darkness|1992
Braindead|1992
The Blair Witch Project|1999
Ginger Snaps|2000
May|2002
Trick 'r Treat|2007
Martyrs|2008
The Loved Ones|2009
The Cabin in the Woods|2011
`);

// Cult sci-fi: strange futures, B-movie gems and flops that found their fans.
export const CULT_SCIFI = parse(`
Barbarella|1968
Silent Running|1972
Fantastic Planet|1973
Zardoz|1974
Dark Star|1974
Death Race 2000|1975
A Boy and His Dog|1975
Logan's Run|1976
Mad Max|1979
Flash Gordon|1980
Escape from New York|1981
Mad Max 2|1981
Scanners|1981
Heavy Metal|1981
Tron|1982
Videodrome|1983
Repo Man|1984
The Adventures of Buckaroo Banzai Across the 8th Dimension|1984
Brazil|1985
RoboCop|1987
They Live|1988
Twelve Monkeys|1995
The Fifth Element|1997
Starship Troopers|1997
Event Horizon|1997
Cube|1997
Dark City|1998
Donnie Darko|2001
Equilibrium|2002
Primer|2004
Attack the Block|2011
Dredd|2012
Under the Skin|2013
Coherence|2013
`);

// Cult comedy: endlessly quoted, often ignored on release.
export const CULT_COMEDY = parse(`
Harold and Maude|1971
Monty Python and the Holy Grail|1975
The Rocky Horror Picture Show|1975
Life of Brian|1979
Airplane!|1980
Caddyshack|1980
The Blues Brothers|1980
This Is Spinal Tap|1984
Better Off Dead...|1985
Pee-wee's Big Adventure|1985
Little Shop of Horrors|1986
Raising Arizona|1987
Withnail & I|1987
Beetlejuice|1988
Heathers|1989
UHF|1989
Dazed and Confused|1993
Clerks|1994
Ed Wood|1994
Friday|1995
The Big Lebowski|1998
Rushmore|1998
Fear and Loathing in Las Vegas|1998
Office Space|1999
Being John Malkovich|1999
Wet Hot American Summer|2001
Zoolander|2001
Super Troopers|2001
Hedwig and the Angry Inch|2001
Napoleon Dynamite|2004
Shaun of the Dead|2004
Anchorman: The Legend of Ron Burgundy|2004
Idiocracy|2006
Hot Fuzz|2007
Hot Rod|2007
Scott Pilgrim vs. the World|2010
What We Do in the Shadows|2014
`);

// Cult action and crime: car chases, shootouts and outlaws.
export const CULT_ACTION = parse(`
Bullitt|1968
Two-Lane Blacktop|1971
Vanishing Point|1971
Enter the Dragon|1973
Assault on Precinct 13|1976
Rolling Thunder|1977
The Driver|1978
The Warriors|1979
Thief|1981
Commando|1985
To Live and Die in L.A.|1985
Big Trouble in Little China|1986
Road House|1989
Tango & Cash|1989
Point Break|1991
Reservoir Dogs|1992
True Romance|1993
Natural Born Killers|1994
Léon: The Professional|1994
The Crow|1994
Trainspotting|1996
Face/Off|1997
Lock, Stock and Two Smoking Barrels|1998
Run Lola Run|1998
Ghost Dog: The Way of the Samurai|1999
The Boondock Saints|1999
Requiem for a Dream|2000
Snatch|2000
Drive|2011
The Raid|2011
`);

// Cult fantasy and adventure: the ones that raised a generation.
export const CULT_FANTASY = parse(`
Willy Wonka & the Chocolate Factory|1971
Excalibur|1981
Dragonslayer|1981
Time Bandits|1981
The Last Unicorn|1982
Conan the Barbarian|1982
The Dark Crystal|1982
Krull|1983
Gremlins|1984
The NeverEnding Story|1984
Ladyhawke|1985
Legend|1985
Return to Oz|1985
The Black Cauldron|1985
The Goonies|1985
Labyrinth|1986
Highlander|1986
The Princess Bride|1987
Willow|1988
The Adventures of Baron Munchausen|1988
Edward Scissorhands|1990
The Rocketeer|1991
Hocus Pocus|1993
MirrorMask|2005
Stardust|2007
`);

// Cult anime and Asian cinema: from Akira to Battle Royale.
export const CULT_ASIA = parse(`
House|1977
Drunken Master|1978
The 36th Chamber of Shaolin|1978
The Five Venoms|1978
Angel's Egg|1985
A Chinese Ghost Story|1987
Wicked City|1987
Akira|1988
The Killer|1989
Tetsuo: The Iron Man|1989
Hard Boiled|1992
Sonatine|1993
Ninja Scroll|1993
Chungking Express|1994
Ghost in the Shell|1995
Memories|1995
Fallen Angels|1995
Perfect Blue|1997
Hana-bi|1997
Neon Genesis Evangelion: The End of Evangelion|1997
Audition|1999
Battle Royale|2000
Vampire Hunter D: Bloodlust|2000
Ichi the Killer|2001
Visitor Q|2001
Suicide Club|2001
Millennium Actress|2001
Tokyo Godfathers|2003
Kung Fu Hustle|2004
Mind Game|2004
Paprika|2006
Redline|2009
I Saw the Devil|2010
`);

// Midnight movies: the surreal, the shocking and the so-bad-it's-good.
export const MIDNIGHT = parse(`
Freaks|1932
Plan 9 from Outer Space|1957
Daisies|1966
El Topo|1970
Valerie and Her Week of Wonders|1970
A Clockwork Orange|1971
Pink Flamingos|1972
The Holy Mountain|1973
Female Trouble|1974
Eraserhead|1977
Forbidden Zone|1980
Liquid Sky|1982
Blue Velvet|1986
Santa Sangre|1989
The Cook, the Thief, His Wife & Her Lover|1989
Begotten|1990
Wild at Heart|1990
Naked Lunch|1991
Dead Man|1995
Lost Highway|1997
Pi|1998
The Room|2003
Rubber|2010
`);
