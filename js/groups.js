// "Grupla" oyununun kelime grupları. Bir kelime birden fazla grupta geçebilir:
// bulmaca kurulurken aynı kelimeyi paylaşan gruplar yan yana seçilmez.
const G = {
en: `
Fruits: apple banana cherry grape lemon mango peach pear orange plum kiwi
Colors: red blue green yellow purple orange pink brown violet
Pets: dog cat hamster rabbit parrot goldfish
Big cats: lion tiger leopard jaguar cheetah puma
Farm animals: cow sheep goat pig horse donkey chicken
Sea animals: shark whale dolphin octopus crab squid turtle
Insects: ant bee mosquito beetle butterfly moth wasp
Birds: eagle owl crow penguin parrot sparrow swan crane
Planets: mercury venus earth mars jupiter saturn uranus neptune
Chemical elements: iron gold silver oxygen carbon helium neon mercury copper
Car brands: ford tesla toyota honda jaguar nissan volvo mercedes
Kitchen tools: fork spoon knife pan whisk grater ladle
Workshop tools: hammer drill saw wrench pliers file chisel
Furniture: table chair sofa desk bed shelf wardrobe
Clothes: shirt jacket socks scarf belt coat gloves jeans
Body parts: arm leg knee elbow shoulder ankle chin
Weather: rain snow wind storm fog hail thunder
School subjects: math history physics art geography biology music
Sports: football tennis boxing golf swimming hockey cricket
Instruments: guitar piano drum violin flute trumpet organ
Board and table games: chess checkers monopoly poker dominoes backgammon
Card suits and faces: spade heart diamond club king queen jack ace
Gems: diamond ruby emerald sapphire pearl opal topaz
Metals you can print or cast: bronze steel aluminium titanium brass zinc
Computer parts: mouse keyboard monitor processor fan cable speaker
File types: pdf zip png gif doc exe txt
Drinks: tea coffee milk juice water soda lemonade
Vegetables: carrot potato onion spinach cucumber broccoli cabbage
Jobs: doctor teacher pilot plumber lawyer chef nurse baker
Buildings: castle tower museum school hotel library hospital
Vehicles: bus train truck bicycle tractor helicopter ship
Emotions: anger joy fear envy love pride shame
Movie genres: horror comedy action drama western romance thriller
Mythical creatures: dragon unicorn vampire mermaid phoenix giant troll
Space words: star comet galaxy orbit rocket asteroid astronaut
Can follow FIRE: place man work fly wall ball
Can follow SUN: flower light set rise glasses burn
Can follow SNOW: man ball flake board storm
Can follow RAIN: bow coat drop forest fall
Can follow FOOT: ball print step note path
Can come before BOOK: note cook face text hand
Can come before PHONE: head smart micro mega tele
Can come before ROOM: bed bath class show mush
Things with keys: piano keyboard map lock car
Things with wings: airplane bird butterfly angel dragon bat
Things that are round: ball wheel coin globe pizza button
Things you can break: glass record promise window rule heart
Things you can catch: ball cold fish bus thief
Things with teeth: comb saw zipper shark gear
Things with a screen: phone tablet laptop television cinema
Things in a wallet: cash card receipt coin photo
Ways to walk: stroll march limp wander tiptoe stomp
Ways to say big: huge giant massive enormous vast colossal
Ways to say fast: quick rapid swift speedy hasty
Ways to look: stare glance peek gaze glimpse
Days without DAY: mon tues wednes thurs fri satur
Same sound as a number: won too for ate
Social media actions: like share follow post comment block
Pizza toppings: cheese mushroom olive pepperoni pineapple onion
Desserts: cake pudding brownie donut pie cookie
Languages: turkish english german spanish french italian
Capital cities: ankara london paris berlin rome madrid tokyo
Countries: turkey japan brazil egypt canada france italy
Hidden animals inside: scatter education crown beard cowboy
Words that read the same backwards: level radar kayak civic madam noon
`,
tr: `
Meyveler: elma armut kiraz üzüm çilek muz şeftali ayva kivi erik
Renkler: kırmızı mavi yeşil sarı mor turuncu pembe lacivert
Sebzeler: havuç patates soğan ıspanak lahana biber pırasa kabak
Çiftlik hayvanları: inek koyun keçi eşek tavuk hindi at
Yırtıcı hayvanlar: aslan kaplan leopar kurt sırtlan çita
Deniz canlıları: köpekbalığı balina yunus ahtapot yengeç kalamar
Balık çeşitleri: hamsi levrek çipura palamut lüfer istavrit
Böcekler: karınca arı sivrisinek kelebek çekirge hamamböceği
Kuşlar: kartal baykuş karga serçe martı papağan leylek
Gezegenler: merkür venüs dünya mars jüpiter satürn neptün
Elementler: demir altın gümüş oksijen karbon helyum bakır
Mutfak aletleri: çatal kaşık bıçak tava kepçe rende süzgeç
Atölye aletleri: çekiç matkap testere pense tornavida eğe keski
Mobilyalar: masa sandalye koltuk yatak dolap raf sehpa
Giysiler: gömlek ceket çorap atkı kemer pantolon eldiven
Vücut bölümleri: kol bacak diz dirsek omuz bilek çene
Hava olayları: yağmur kar rüzgar fırtına sis dolu
Okul dersleri: matematik tarih fizik coğrafya biyoloji müzik
Sporlar: futbol tenis boks yüzme güreş voleybol okçuluk
Çalgılar: gitar piyano davul keman bağlama zurna ney
Masa oyunları: satranç tavla okey dama domino batak
Değerli taşlar: elmas yakut zümrüt safir inci topaz
Bilgisayar parçaları: fare klavye monitör işlemci fan kablo
İçecekler: çay kahve süt ayran şalgam limonata boza
Kebapçıda bulunur: adana lahmacun urfa pide ciğer beyti
Tatlılar: baklava künefe sütlaç kadayıf lokum aşure
Çorbalar: mercimek ezogelin işkembe tarhana yayla domates
Meslekler: doktor öğretmen pilot tesisatçı avukat aşçı marangoz
Taşıtlar: otobüs tren kamyon bisiklet traktör vapur tramvay
Duygular: öfke sevinç korku kıskançlık gurur utanç
Film türleri: korku komedi aksiyon dram belgesel gerilim
Masal yaratıkları: ejderha cadı dev peri cüce zümrüdüanka
Uzayla ilgili: yıldız galaksi yörünge roket asteroit astronot
Bölgeler: ege marmara akdeniz karadeniz
Şehirler: ankara izmir bursa adana antalya trabzon konya
Plakası tek haneli iller: adana ağrı ankara antalya amasya afyon
Göller: van tuz beyşehir eğirdir sapanca iznik
Nehirler: kızılırmak fırat dicle sakarya meriç gediz
Ülkeler: japonya brezilya mısır kanada fransa italya
Tahıllar ve bakliyat: buğday arpa mısır nohut fasulye mercimek
Baharatlar: kimyon nane pulbiber tarçın sumak kekik
Kuruyemişler: fındık fıstık ceviz badem leblebi kaju
Çiçekler: gül lale papatya menekşe karanfil sümbül
Ağaçlar: çam meşe kavak çınar söğüt ceviz
Hem hayvan hem burç: koç boğa yengeç aslan akrep oğlak
Aylar: ocak mart nisan mayıs ekim kasım
Kapı ile ilgili: kol kilit zil eşik menteşe anahtar
Dişi olan şeyler: tarak testere fermuar köpekbalığı çark
Kanadı olan şeyler: uçak pervane kelebek melek kartal
Yuvarlak şeyler: top tekerlek bilye düğme pizza
Kırılabilen şeyler: cam rekor kalp tabak rüya
Ekranı olan şeyler: telefon tablet televizyon saat laptop
Sosyal medyada yapılır: beğenmek paylaşmak engellemek takip yorum
Tersten de aynı okunur: kabak kepek kütük makam küllük kazak
Akrabalar: hala teyze amca dayı yenge kuzen
Büyük demenin yolları: kocaman devasa iri muazzam dev
Hızlı demenin yolları: çabuk seri süratli acele çevik
Bakmanın yolları: süzmek dikizlemek gözlemek incelemek seyretmek
Para birimleri: lira dolar avro sterlin yen dinar
Kahvaltıda olur: zeytin peynir reçel yumurta bal sucuk
Berberde bulunur: makas ustura ayna fön tarak kolonya
Sokak oyunları: saklambaç yakartop istop körebe seksek misket
`};

// Gözden kaçan hataları ayıkla: tek satır -> {title, words}
function parse(lang) {
  return G[lang].trim().split('\n').map(line => {
    const i = line.indexOf(':');
    return { title: line.slice(0, i).trim(), words: line.slice(i + 1).trim().split(/\s+/) };
  }).filter(g => g.words.length >= 4);
}
export const GROUPS = { en: parse('en'), tr: parse('tr') };
