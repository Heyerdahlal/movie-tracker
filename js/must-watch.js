// Hand-picked "must watch" lists, as title and release year. Each title is
// matched on TMDB by name and year (within a year either way) on the device,
// so no ids need maintaining here. Edit freely: one "Title|Year" per line.

const parse = (text) => text.trim().split('\n').map((l) => l.trim()).filter(Boolean).map((l) => { const [t, y] = l.split('|'); return [t.trim(), Number(y)]; });

// Films widely regarded as cult classics: midnight movies, oddities, flops that
// found their audience later, and genre favourites with devoted fans.
export const CULT = parse(`
The Rocky Horror Picture Show|1975
The Big Lebowski|1998
Donnie Darko|2001
Fight Club|1999
Blade Runner|1982
A Clockwork Orange|1971
Night of the Living Dead|1968
The Evil Dead|1981
Evil Dead II|1987
Army of Darkness|1992
Monty Python and the Holy Grail|1975
Monty Python's Life of Brian|1979
This Is Spinal Tap|1984
The Princess Bride|1987
Office Space|1999
Heathers|1989
Repo Man|1984
Eraserhead|1977
Blue Velvet|1986
Mulholland Drive|2001
Brazil|1985
The Warriors|1979
Escape from New York|1981
Big Trouble in Little China|1986
They Live|1988
The Thing|1982
Re-Animator|1985
Dawn of the Dead|1978
The Texas Chain Saw Massacre|1974
Suspiria|1977
The Wicker Man|1973
Withnail & I|1987
Harold and Maude|1971
Being John Malkovich|1999
Clerks|1994
Dazed and Confused|1993
Trainspotting|1996
Reservoir Dogs|1992
Oldboy|2003
Battle Royale|2000
Akira|1988
Ghost in the Shell|1995
Tetsuo: The Iron Man|1989
House|1977
El Topo|1970
The Holy Mountain|1973
Pink Flamingos|1972
Plan 9 from Outer Space|1957
The Room|2003
Flash Gordon|1980
Labyrinth|1986
The Dark Crystal|1982
Time Bandits|1981
Videodrome|1983
Scanners|1981
The Fly|1986
RoboCop|1987
Starship Troopers|1997
Dredd|2012
Mad Max|1979
Mad Max 2|1981
The Adventures of Buckaroo Banzai Across the 8th Dimension|1984
Bad Taste|1987
Braindead|1992
The Toxic Avenger|1984
Killer Klowns from Outer Space|1988
Tremors|1990
Shaun of the Dead|2004
Hot Fuzz|2007
Scott Pilgrim vs. the World|2010
Napoleon Dynamite|2004
Wet Hot American Summer|2001
Zoolander|2001
Anchorman: The Legend of Ron Burgundy|2004
Hot Rod|2007
Super Troopers|2001
Friday|1995
Ghost Dog: The Way of the Samurai|1999
The Boondock Saints|1999
Point Break|1991
Road House|1989
Commando|1985
Hard Boiled|1992
The Killer|1989
Enter the Dragon|1973
Drive|2011
Léon: The Professional|1994
Run Lola Run|1998
Requiem for a Dream|2000
Pi|1998
Primer|2004
Cube|1997
Event Horizon|1997
Dark City|1998
Equilibrium|2002
The Fifth Element|1997
Twelve Monkeys|1995
The Crow|1994
Hedwig and the Angry Inch|2001
Little Shop of Horrors|1986
The Blues Brothers|1980
Fear and Loathing in Las Vegas|1998
Natural Born Killers|1994
True Romance|1993
Rushmore|1998
Ed Wood|1994
Beetlejuice|1988
Pee-wee's Big Adventure|1985
Gremlins|1984
The Lost Boys|1987
Near Dark|1987
Fright Night|1985
An American Werewolf in London|1981
The Return of the Living Dead|1985
Hellraiser|1987
Phantasm|1979
Basket Case|1982
Society|1989
The Blair Witch Project|1999
Ginger Snaps|2000
Trick 'r Treat|2007
The Cabin in the Woods|2011
It Follows|2014
Under the Skin|2013
Vanishing Point|1971
Two-Lane Blacktop|1971
Death Race 2000|1975
Freaks|1932
Carnival of Souls|1962
Barbarella|1968
Kung Fu Hustle|2004
Ichi the Killer|2001
Audition|1999
Tron|1982
Highlander|1986
Heavy Metal|1981
Fantastic Planet|1973
The Last Unicorn|1982
Paprika|2006
Perfect Blue|1997
Ninja Scroll|1993
Redline|2009
Mind Game|2004
`);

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

export const HORROR = parse(`
Nosferatu|1922
Frankenstein|1931
Bride of Frankenstein|1935
Psycho|1960
Rosemary's Baby|1968
Night of the Living Dead|1968
The Wicker Man|1973
Don't Look Now|1973
The Exorcist|1973
The Texas Chain Saw Massacre|1974
Jaws|1975
Carrie|1976
The Omen|1976
Suspiria|1977
Halloween|1978
Dawn of the Dead|1978
Alien|1979
The Shining|1980
The Evil Dead|1981
An American Werewolf in London|1981
The Thing|1982
Poltergeist|1982
A Nightmare on Elm Street|1984
The Fly|1986
Hellraiser|1987
Misery|1990
The Silence of the Lambs|1991
Candyman|1992
Scream|1996
Ring|1998
The Blair Witch Project|1999
Audition|1999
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
The Cabin in the Woods|2011
The Conjuring|2013
The Babadook|2014
It Follows|2014
The Witch|2015
Train to Busan|2016
The Wailing|2016
Get Out|2017
Hereditary|2018
Midsommar|2019
Talk to Me|2023
`);

export const SCIFI = parse(`
Metropolis|1927
The Day the Earth Stood Still|1951
Forbidden Planet|1956
Invasion of the Body Snatchers|1956
2001: A Space Odyssey|1968
Planet of the Apes|1968
Solaris|1972
Star Wars|1977
Close Encounters of the Third Kind|1977
Alien|1979
Stalker|1979
The Empire Strikes Back|1980
Blade Runner|1982
E.T. the Extra-Terrestrial|1982
The Thing|1982
The Terminator|1984
Back to the Future|1985
Brazil|1985
Aliens|1986
RoboCop|1987
Akira|1988
Total Recall|1990
Terminator 2: Judgment Day|1991
Jurassic Park|1993
Ghost in the Shell|1995
Twelve Monkeys|1995
Gattaca|1997
Contact|1997
The Fifth Element|1997
Starship Troopers|1997
Dark City|1998
The Matrix|1999
Minority Report|2002
Primer|2004
Eternal Sunshine of the Spotless Mind|2004
Children of Men|2006
WALL·E|2008
Moon|2009
District 9|2009
Inception|2010
Looper|2012
Her|2013
Gravity|2013
Snowpiercer|2013
Interstellar|2014
Edge of Tomorrow|2014
Ex Machina|2015
Mad Max: Fury Road|2015
Arrival|2016
Blade Runner 2049|2017
Annihilation|2018
Dune|2021
Everything Everywhere All at Once|2022
Dune: Part Two|2024
`);
