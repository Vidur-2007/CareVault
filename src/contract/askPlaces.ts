// The places Ask's masker (askMask.ts) knows by name: Indian state and union territory capitals,
// district headquarters, cities and towns of about a lakh people or more, neighbourhoods of the
// largest cities, and a few cities abroad. Written for this app from general knowledge, with the
// spellings people commonly use (old and new names both: Bangalore and Bengaluru, Trichur and Thrissur).
//
// Names that are also everyday words, or common given names or surnames, are left out ("Anand",
// "Sagar", "Puri", "Khanna", "Rohini"), or kept only with a capital (PLACES_CAPITAL_ONLY): a place
// written in lowercase is matched too, so the lists stay with words that are never anything else.

/** Cities, towns and district headquarters, matched in any case. */
export const INDIAN_PLACES: readonly string[] = [
  // Delhi and the NCR
  'Delhi', 'New Delhi', 'Noida', 'Greater Noida', 'Ghaziabad', 'Faridabad', 'Gurugram', 'Gurgaon', 'Sonipat', 'Bahadurgarh',
  // Maharashtra
  'Mumbai', 'Bombay', 'Navi Mumbai', 'Thane', 'Pune', 'Poona', 'Nagpur', 'Nashik', 'Nasik', 'Aurangabad', 'Chhatrapati Sambhajinagar',
  'Solapur', 'Sholapur', 'Kolhapur', 'Amravati', 'Amaravati', 'Akola', 'Jalgaon', 'Dhule', 'Ahmednagar', 'Ahilyanagar', 'Sangli', 'Satara',
  'Latur', 'Nanded', 'Parbhani', 'Chandrapur', 'Wardha', 'Yavatmal', 'Gondia', 'Washim', 'Hingoli', 'Buldhana', 'Osmanabad',
  'Dharashiv', 'Ratnagiri', 'Sindhudurg', 'Alibag', 'Palghar', 'Gadchiroli', 'Panvel', 'Kalyan-Dombivli', 'Dombivli', 'Bhiwandi',
  'Vasai', 'Virar', 'Vasai-Virar', 'Ulhasnagar', 'Ambernath', 'Badlapur', 'Mira-Bhayandar', 'Mira Road', 'Bhayandar', 'Malegaon',
  'Ichalkaranji', 'Barshi', 'Lonavala', 'Baramati', 'Pimpri-Chinchwad',
  // Gujarat
  'Ahmedabad', 'Amdavad', 'Surat', 'Vadodara', 'Baroda', 'Rajkot', 'Bhavnagar', 'Jamnagar', 'Junagadh', 'Gandhinagar', 'Nadiad',
  'Bharuch', 'Navsari', 'Valsad', 'Vapi', 'Mehsana', 'Morbi', 'Porbandar', 'Gandhidham', 'Palanpur', 'Godhra', 'Surendranagar',
  'Amreli', 'Veraval', 'Botad', 'Himmatnagar', 'Patan', 'Dahod', 'Ankleshwar', 'Modasa', 'Rajpipla', 'Lunawada', 'Chhota Udaipur',
  // Rajasthan
  'Jaipur', 'Jodhpur', 'Udaipur', 'Ajmer', 'Bikaner', 'Alwar', 'Bharatpur', 'Bhilwara', 'Sri Ganganagar', 'Ganganagar', 'Barmer',
  'Jaisalmer', 'Chittorgarh', 'Jhunjhunu', 'Churu', 'Nagaur', 'Hanumangarh', 'Dausa', 'Banswara', 'Dungarpur', 'Sirohi', 'Beawar',
  'Kishangarh', 'Jhalawar', 'Baran', 'Karauli', 'Sawai Madhopur', 'Dholpur', 'Rajsamand', 'Pratapgarh', 'Jalore', 'Bhiwadi',
  // Madhya Pradesh
  'Bhopal', 'Indore', 'Gwalior', 'Jabalpur', 'Ujjain', 'Dewas', 'Satna', 'Ratlam', 'Katni', 'Singrauli', 'Burhanpur', 'Khandwa',
  'Chhindwara', 'Shivpuri', 'Vidisha', 'Chhatarpur', 'Damoh', 'Mandsaur', 'Khargone', 'Neemuch', 'Hoshangabad', 'Narmadapuram',
  'Itarsi', 'Sehore', 'Betul', 'Seoni', 'Datia', 'Morena', 'Balaghat', 'Shahdol', 'Tikamgarh', 'Raisen', 'Rajgarh', 'Shajapur',
  'Jhabua', 'Alirajpur', 'Barwani', 'Dindori', 'Mandla', 'Umaria', 'Ashoknagar', 'Harda', 'Anuppur', 'Narsinghpur',
  'Sheopur', 'Agar Malwa', 'Niwari', 'Maihar', 'Pithampur',
  // Chhattisgarh
  'Raipur', 'Bhilai', 'Bilaspur', 'Korba', 'Rajnandgaon', 'Jagdalpur', 'Raigarh', 'Ambikapur', 'Dhamtari', 'Mahasamund', 'Kanker',
  'Janjgir', 'Kawardha', 'Bemetara', 'Balod', 'Mungeli', 'Dantewada', 'Bijapur', 'Sukma', 'Kondagaon', 'Narayanpur', 'Baikunthpur',
  'Jashpur', 'Surajpur', 'Balrampur', 'Gariaband', 'Baloda Bazar', 'Chirmiri',
  // Uttar Pradesh
  'Lucknow', 'Kanpur', 'Agra', 'Varanasi', 'Banaras', 'Benares', 'Prayagraj', 'Allahabad', 'Meerut', 'Bareilly', 'Aligarh',
  'Moradabad', 'Saharanpur', 'Gorakhpur', 'Jhansi', 'Mathura', 'Vrindavan', 'Firozabad', 'Ayodhya', 'Faizabad', 'Muzaffarnagar',
  'Shahjahanpur', 'Rampur', 'Etawah', 'Mirzapur', 'Bulandshahr', 'Sambhal', 'Amroha', 'Hardoi', 'Fatehpur', 'Raebareli', 'Rae Bareli',
  'Sitapur', 'Bahraich', 'Unnao', 'Jaunpur', 'Lakhimpur', 'Lakhimpur Kheri', 'Hapur', 'Gonda', 'Azamgarh', 'Ballia', 'Deoria',
  'Sultanpur', 'Etah', 'Mainpuri', 'Budaun', 'Badaun', 'Pilibhit', 'Lalitpur', 'Barabanki', 'Ghazipur', 'Chandauli', 'Bijnor',
  'Baghpat', 'Shamli', 'Kasganj', 'Farrukhabad', 'Kannauj', 'Auraiya', 'Hamirpur', 'Mahoba', 'Chitrakoot', 'Kaushambi', 'Pratapgarh',
  'Amethi', 'Bhadohi', 'Sonbhadra', 'Robertsganj', 'Kushinagar', 'Padrauna', 'Maharajganj', 'Siddharthnagar', 'Sant Kabir Nagar',
  'Khalilabad', 'Shravasti', 'Akbarpur', 'Ambedkar Nagar', 'Orai', 'Jalaun', 'Modinagar', 'Khurja', 'Hathras',
  // Uttarakhand
  'Dehradun', 'Haridwar', 'Roorkee', 'Haldwani', 'Rudrapur', 'Kashipur', 'Rishikesh', 'Nainital', 'Almora', 'Pithoragarh', 'Kotdwar',
  'Mussoorie', 'Uttarkashi', 'Chamoli', 'Gopeshwar', 'Bageshwar', 'Champawat', 'Rudraprayag',
  // Himachal Pradesh
  'Shimla', 'Dharamshala', 'Dharamsala', 'Solan', 'Kullu', 'Manali', 'Chamba', 'Nahan', 'Kangra', 'Palampur', 'Keylong', 'Reckong Peo',
  // Punjab, Haryana and Chandigarh
  'Chandigarh', 'Mohali', 'Panchkula', 'Ludhiana', 'Amritsar', 'Jalandhar', 'Jullundur', 'Patiala', 'Bathinda', 'Bhatinda',
  'Hoshiarpur', 'Pathankot', 'Firozpur', 'Ferozepur', 'Phagwara', 'Kapurthala', 'Barnala', 'Sangrur', 'Abohar', 'Malerkotla',
  'Muktsar', 'Fazilka', 'Gurdaspur', 'Faridkot', 'Rupnagar', 'Ropar', 'Nawanshahr', 'Tarn Taran', 'Fatehgarh Sahib', 'Batala',
  'Rajpura', 'Zirakpur', 'Panipat', 'Ambala', 'Yamunanagar', 'Rohtak', 'Hisar', 'Hissar', 'Karnal', 'Bhiwani', 'Sirsa', 'Jind',
  'Thanesar', 'Kurukshetra', 'Kaithal', 'Rewari', 'Palwal', 'Jhajjar', 'Narnaul', 'Fatehabad', 'Mahendragarh', 'Charkhi Dadri',
  // Jammu and Kashmir, Ladakh
  'Srinagar', 'Jammu', 'Anantnag', 'Baramulla', 'Sopore', 'Kathua', 'Udhampur', 'Pulwama', 'Kupwara', 'Budgam', 'Rajouri', 'Poonch',
  'Doda', 'Kishtwar', 'Ganderbal', 'Bandipora', 'Shopian', 'Kulgam', 'Kargil',
  // Bihar
  'Patna', 'Bhagalpur', 'Muzaffarpur', 'Darbhanga', 'Purnia', 'Purnea', 'Bihar Sharif', 'Arrah', 'Begusarai', 'Katihar', 'Munger',
  'Chapra', 'Saharsa', 'Sasaram', 'Hajipur', 'Dehri', 'Siwan', 'Motihari', 'Nawada', 'Bettiah', 'Bagaha', 'Kishanganj', 'Jamalpur',
  'Jehanabad', 'Buxar', 'Madhubani', 'Samastipur', 'Sitamarhi', 'Supaul', 'Araria', 'Madhepura', 'Khagaria', 'Lakhisarai', 'Sheikhpura',
  'Jamui', 'Gopalganj', 'Sheohar', 'Bhabua', 'Aurangabad', 'Rajgir', 'Bodh Gaya', 'Nalanda',
  // Jharkhand
  'Ranchi', 'Jamshedpur', 'Dhanbad', 'Bokaro', 'Deoghar', 'Hazaribagh', 'Giridih', 'Ramgarh', 'Dumka', 'Phusro', 'Medininagar',
  'Daltonganj', 'Chaibasa', 'Gumla', 'Lohardaga', 'Pakur', 'Godda', 'Sahibganj', 'Jamtara', 'Latehar', 'Simdega', 'Khunti', 'Koderma',
  'Garhwa', 'Seraikela', 'Adityapur',
  // West Bengal
  'Kolkata', 'Calcutta', 'Howrah', 'Durgapur', 'Asansol', 'Siliguri', 'Darjeeling', 'Kharagpur', 'Bardhaman', 'Burdwan', 'Malda',
  'Haldia', 'Krishnanagar', 'Baharampur', 'Berhampore', 'Bankura', 'Purulia', 'Midnapore', 'Medinipur', 'Tamluk',
  'Cooch Behar', 'Jalpaiguri', 'Alipurduar', 'Raiganj', 'Balurghat', 'Chinsurah', 'Hooghly', 'Serampore', 'Barasat',
  'Barrackpore', 'Bidhannagar', 'Habra', 'Bongaon', 'Shantiniketan', 'Bolpur', 'Kalimpong', 'Jhargram',
  // Odisha
  'Bhubaneswar', 'Cuttack', 'Rourkela', 'Berhampur', 'Brahmapur', 'Sambalpur', 'Balasore', 'Baleshwar', 'Bhadrak', 'Baripada',
  'Jharsuguda', 'Jeypore', 'Bargarh', 'Rayagada', 'Bolangir', 'Balangir', 'Koraput', 'Kendrapara', 'Jajpur', 'Angul', 'Dhenkanal',
  'Keonjhar', 'Kendujhar', 'Sundargarh', 'Phulbani', 'Bhawanipatna', 'Nabarangpur', 'Malkangiri', 'Paralakhemundi', 'Nuapada',
  'Sonepur', 'Boudh', 'Deogarh', 'Nayagarh', 'Khordha', 'Jagatsinghpur', 'Talcher', 'Paradip',
  // North-east
  'Guwahati', 'Gauhati', 'Dispur', 'Silchar', 'Dibrugarh', 'Jorhat', 'Tezpur', 'Nagaon', 'Tinsukia', 'Bongaigaon', 'Dhubri',
  'Karimganj', 'Sivasagar', 'Goalpara', 'Barpeta', 'Golaghat', 'North Lakhimpur', 'Diphu', 'Haflong', 'Kokrajhar', 'Mangaldoi',
  'Nalbari', 'Hailakandi', 'Morigaon', 'Hojai', 'Shillong', 'Tura', 'Jowai', 'Nongpoh', 'Imphal', 'Churachandpur', 'Thoubal', 'Ukhrul',
  'Aizawl', 'Lunglei', 'Champhai', 'Kolasib', 'Serchhip', 'Kohima', 'Dimapur', 'Mokokchung', 'Wokha', 'Tuensang', 'Agartala',
  'Udaipur Tripura', 'Dharmanagar', 'Kailashahar', 'Itanagar', 'Naharlagun', 'Pasighat', 'Tawang', 'Gangtok', 'Namchi',
  'Gyalshing',
  // Karnataka
  'Bengaluru', 'Bangalore', 'Mysuru', 'Mysore', 'Mangaluru', 'Mangalore', 'Hubballi', 'Hubli', 'Dharwad', 'Hubli-Dharwad', 'Belagavi',
  'Belgaum', 'Kalaburagi', 'Gulbarga', 'Ballari', 'Bellary', 'Vijayapura', 'Shivamogga', 'Shimoga', 'Tumakuru', 'Tumkur',
  'Davanagere', 'Davangere', 'Raichur', 'Bidar', 'Hosapete', 'Hospet', 'Gadag', 'Udupi', 'Manipal', 'Mandya', 'Chikkamagaluru',
  'Chikmagalur', 'Chitradurga', 'Kolar', 'Chikkaballapur', 'Ramanagara', 'Karwar', 'Bagalkot', 'Bagalkote', 'Haveri', 'Koppal',
  'Yadgir', 'Madikeri', 'Chamarajanagar', 'Bhadravati', 'Gangavati', 'Hoskote', 'Doddaballapur', 'Kanakapura', 'Channapatna',
  'Puttur', 'Sirsi', 'Bhatkal', 'Kundapura', 'Gokak', 'Nippani', 'Robertsonpet', 'Kolar Gold Fields',
  // Kerala
  'Thiruvananthapuram', 'Trivandrum', 'Kochi', 'Cochin', 'Ernakulam', 'Kozhikode', 'Calicut', 'Thrissur', 'Trichur', 'Kollam',
  'Quilon', 'Alappuzha', 'Alleppey', 'Kottayam', 'Palakkad', 'Palghat', 'Kannur', 'Cannanore', 'Malappuram', 'Kasaragod',
  'Kasargod', 'Pathanamthitta', 'Idukki', 'Painavu', 'Wayanad', 'Kalpetta', 'Thodupuzha', 'Thalassery', 'Tellicherry', 'Ponnani',
  'Vadakara', 'Guruvayur', 'Changanassery', 'Changanacherry', 'Tiruvalla', 'Thiruvalla', 'Aluva', 'Alwaye', 'Angamaly',
  'Perumbavoor', 'Muvattupuzha', 'Kayamkulam', 'Manjeri', 'Tirur', 'Kottarakkara', 'Punalur', 'Kanhangad', 'Payyanur',
  'Nedumangad', 'Neyyattinkara', 'Attingal', 'Varkala', 'Chalakudy', 'Kodungallur', 'Irinjalakuda', 'Ottapalam', 'Shoranur',
  'Mannarkkad', 'Perinthalmanna', 'Kunnamkulam', 'Cherthala', 'Mavelikkara', 'Adoor', 'Munnar', 'Kattappana', 'Sulthan Bathery',
  // Tamil Nadu
  'Chennai', 'Madras', 'Coimbatore', 'Kovai', 'Madurai', 'Tiruchirappalli', 'Tiruchirapalli', 'Trichy', 'Tiruchi', 'Salem',
  'Tiruppur', 'Tirupur', 'Vellore', 'Thoothukudi', 'Tuticorin', 'Tirunelveli', 'Nellai', 'Dindigul', 'Thanjavur', 'Tanjore',
  'Ranipet', 'Sivakasi', 'Karur', 'Udhagamandalam', 'Ooty', 'Hosur', 'Nagercoil', 'Kanyakumari', 'Kanchipuram', 'Kancheepuram',
  'Kumbakonam', 'Cuddalore', 'Tiruvannamalai', 'Pollachi', 'Rajapalayam', 'Pudukkottai', 'Pudukottai', 'Vaniyambadi', 'Ambur',
  'Nagapattinam', 'Villupuram', 'Viluppuram', 'Namakkal', 'Krishnagiri', 'Dharmapuri', 'Virudhunagar', 'Sivaganga', 'Sivagangai',
  'Ramanathapuram', 'Rameswaram', 'Karaikudi', 'Tiruvallur', 'Thiruvallur', 'Chengalpattu', 'Chengalpet', 'Kallakurichi', 'Tenkasi',
  'Tirupattur', 'Mayiladuthurai', 'Ariyalur', 'Perambalur', 'Tiruvarur', 'Thiruvarur', 'Gudiyatham', 'Avadi', 'Tambaram', 'Arakkonam',
  'Kodaikanal', 'Theni', 'Bodinayakanur', 'Kovilpatti', 'Srivilliputhur', 'Aruppukottai', 'Mettupalayam', 'Gobichettipalayam',
  'Sathyamangalam', 'Dharapuram', 'Udumalpet', 'Udumalaipettai', 'Attur', 'Mettur', 'Neyveli', 'Chidambaram', 'Sirkazhi',
  'Pattukkottai', 'Mannargudi', 'Vriddhachalam', 'Tindivanam', 'Arani', 'Walajapet', 'Tiruttani', 'Gummidipoondi', 'Sriperumbudur',
  'Marthandam', 'Kayalpattinam', 'Tiruchendur', 'Sankarankovil', 'Ambasamudram', 'Coonoor', 'Kotagiri',
  // Puducherry
  'Puducherry', 'Pondicherry', 'Pondy', 'Karaikal', 'Yanam',
  // Andhra Pradesh
  'Visakhapatnam', 'Vizag', 'Vijayawada', 'Bezawada', 'Guntur', 'Nellore', 'Kurnool', 'Rajahmundry', 'Rajamahendravaram', 'Kakinada',
  'Tirupati', 'Kadapa', 'Cuddapah', 'Anantapur', 'Anantapuramu', 'Eluru', 'Ongole', 'Vizianagaram', 'Srikakulam', 'Machilipatnam',
  'Tenali', 'Proddatur', 'Chittoor', 'Hindupur', 'Bhimavaram', 'Madanapalle', 'Guntakal', 'Dharmavaram', 'Gudivada', 'Narasaraopet',
  'Tadipatri', 'Nandyal', 'Adoni', 'Tadepalligudem', 'Chilakaluripet', 'Amalapuram', 'Narsipatnam', 'Anakapalle', 'Bapatla',
  'Chirala', 'Gudur', 'Srikalahasti', 'Puttaparthi', 'Rayachoti', 'Paderu', 'Parvathipuram', 'Palakonda', 'Mangalagiri',
  'Kovvur', 'Nidadavolu', 'Palasa', 'Tanuku', 'Jaggayyapeta', 'Nuzvid', 'Markapur', 'Kandukur', 'Yemmiganur', 'Kadiri',
  // Telangana
  'Hyderabad', 'Secunderabad', 'Warangal', 'Hanamkonda', 'Karimnagar', 'Nizamabad', 'Khammam', 'Ramagundam', 'Mahbubnagar',
  'Mahabubnagar', 'Nalgonda', 'Adilabad', 'Suryapet', 'Siddipet', 'Miryalaguda', 'Mancherial', 'Sangareddy', 'Kothagudem',
  'Jagtial', 'Jagityal', 'Wanaparthy', 'Kamareddy', 'Vikarabad', 'Bhongir', 'Bhuvanagiri', 'Jangaon', 'Bodhan', 'Gadwal',
  'Nagarkurnool', 'Narayanpet', 'Mahabubabad', 'Bhupalpally', 'Peddapalli', 'Sircilla', 'Asifabad', 'Kagaznagar',
  'Bellampalli', 'Zaheerabad', 'Shadnagar', 'Kodad', 'Armoor', 'Metpally', 'Korutla',
  // Goa
  'Goa', 'Panaji', 'Panjim', 'Margao', 'Madgaon', 'Vasco da Gama', 'Mapusa', 'Bicholim', 'Canacona', 'Quepem', 'Sanguem',
  // Spellings people often write
  'Banglore', 'Bangaluru', 'Bengalooru', 'Hydrabad', 'Hyderbad', 'Kolkatta', 'Trivendrum', 'Vishakhapatnam', 'Vishakapatnam',
  'Thirunelveli', 'Thiruvannamalai', 'Thiruchirappalli', 'Tiruchy', 'Pondichery', 'Allepey', 'Ernakulum', 'Kozhikkode', 'Dilli',
  'Benaras', 'Gurgoan', 'Mumbaai', 'Chenai', 'Kanchi',
  // Union territories
  'Port Blair', 'Sri Vijaya Puram', 'Kavaratti', 'Silvassa',
];

/**
 * Places that are also everyday words or names in lowercase ("erode", "gaya", "mandi" is a market,
 * "basti" a settlement): matched only as written with a capital.
 */
export const PLACES_CAPITAL_ONLY: readonly string[] = [
  'Erode', 'Gaya', 'Mandi', 'Banda', 'Basti', 'Kota', 'Durg', 'Una', 'Mau', 'Pali', 'Guna', 'Mansa', 'Rewa', 'Bhind', 'Sikar',
  'Bundi', 'Tonk', 'Bhuj', 'Diu', 'Daman', 'Medak', 'Moga', 'Ponda', 'Bhandara', 'Beed',
  'Mahe', 'Dwarka', 'Jind', 'Tehri', 'Sion', 'Khar', 'Kasba', 'Leh', 'Loni', 'Jalna', 'Oros', 'Kavali', 'Tandur',
  'Mulugu', 'Pashan', 'Hoodi', 'Ziro', 'Chatra', 'Muscat', 'Dum Dum', 'Dumdum',
  // Neighbourhoods named in English words.
  'Salt Lake', 'Lake Town', 'Model Town', 'Civil Lines', 'Green Park', 'Red Hills', 'Electronic City', 'Wilson Garden', 'Richmond Town',
  'Cox Town', 'Frazer Town', 'Grant Road', 'Marine Lines', 'Breach Candy', 'Malabar Hill', 'Cuffe Parade', 'Nariman Point', 'Antop Hill',
  'Park Circus', 'Hitech City', 'HITEC City', 'Lower Parel', 'Diamond Harbour', 'Mount Abu', 'English Bazar',
];

/**
 * Well-known neighbourhoods of Bengaluru, Mumbai, Chennai, Hyderabad, Delhi, Kolkata and Pune, matched
 * in any case. They become "City 1", 2… like any other place. Ones made of English words ("Salt Lake",
 * "Model Town") are in PLACES_CAPITAL_ONLY.
 */
export const LOCALITIES: readonly string[] = [
  // Bengaluru
  'Indiranagar', 'Indira Nagar', 'Koramangala', 'Jayanagar', 'Malleshwaram', 'Malleswaram', 'Rajajinagar', 'Basavanagudi',
  'Whitefield', 'Marathahalli', 'HSR Layout', 'BTM Layout', 'JP Nagar', 'J P Nagar', 'Banashankari', 'Hebbal', 'Yelahanka',
  'Bellandur', 'Sarjapur', 'Hennur', 'Banaswadi', 'Ulsoor', 'Halasuru', 'Domlur', 'RT Nagar', 'Sadashivanagar',
  'Vijayanagar', 'Yeshwanthpur', 'Yeshwantpur', 'Peenya', 'Kengeri', 'Bommanahalli', 'Kalyan Nagar', 'Kammanahalli',
  'Shivajinagar', 'Seshadripuram', 'Basaveshwaranagar', 'Mahadevapura', 'KR Puram', 'K R Puram', 'Brookefield', 'Kadugodi',
  'Bannerghatta', 'Nagarbhavi', 'Jalahalli', 'Vidyaranyapura', 'Sahakar Nagar', 'Thanisandra', 'Hulimavu', 'Begur',
  'Kumaraswamy Layout', 'Uttarahalli', 'Padmanabhanagar', 'Sanjaynagar',
  // Mumbai and Navi Mumbai
  'Andheri', 'Bandra', 'Borivali', 'Dadar', 'Kurla', 'Juhu', 'Colaba', 'Powai', 'Worli', 'Malad', 'Goregaon', 'Ghatkopar', 'Mulund',
  'Chembur', 'Vikhroli', 'Santacruz', 'Vile Parle', 'Kandivali', 'Dahisar', 'Matunga', 'Parel', 'Byculla', 'Lokhandwala', 'Versova',
  'Mahim', 'Wadala', 'Bhandup', 'Kanjurmarg', 'Tardeo', 'Churchgate',
  'Vashi', 'Nerul', 'Belapur', 'CBD Belapur', 'Kharghar', 'Airoli', 'Ghansoli', 'Sanpada', 'Kopar Khairane',
  'Jogeshwari', 'Prabhadevi', 'Mazgaon', 'Chandivali',
  // Chennai
  'Adyar', 'Mylapore', 'T Nagar', 'T. Nagar', 'Anna Nagar', 'Velachery', 'Guindy', 'Nungambakkam', 'Egmore', 'Kilpauk',
  'Besant Nagar', 'Thiruvanmiyur', 'Porur', 'Vadapalani', 'Kodambakkam', 'Ashok Nagar', 'KK Nagar', 'K K Nagar', 'Saidapet',
  'Chromepet', 'Pallavaram', 'Perungudi', 'Sholinganallur', 'Medavakkam', 'Ambattur', 'Perambur', 'Royapettah', 'Triplicane',
  'Alwarpet', 'Teynampet', 'Mandaveli', 'Choolaimedu', 'Aminjikarai', 'Purasawalkam', 'Kolathur', 'Villivakkam', 'Washermanpet',
  'Tondiarpet', 'Madipakkam', 'Nanganallur', 'Kotturpuram', 'Thoraipakkam', 'Pallikaranai', 'Valasaravakkam', 'West Mambalam',
  'Mambalam', 'Ramapuram', 'Selaiyur', 'Adambakkam', 'Virugambakkam', 'Ashok Pillar', 'Thiruvottiyur', 'Ennore',
  // Hyderabad and Secunderabad
  'Banjara Hills', 'Jubilee Hills', 'Gachibowli', 'Madhapur', 'Kondapur', 'Kukatpally', 'Ameerpet', 'Begumpet', 'Somajiguda',
  'Dilsukhnagar', 'LB Nagar', 'Mehdipatnam', 'Tolichowki', 'Charminar', 'Abids', 'Himayatnagar', 'Barkatpura', 'Malakpet',
  'Habsiguda', 'Tarnaka', 'Miyapur', 'Manikonda', 'Kompally', 'Alwal', 'Bowenpally', 'Trimulgherry', 'Nampally', 'Masab Tank',
  'Lakdikapul', 'Khairatabad', 'Panjagutta', 'Punjagutta', 'Erragadda', 'Sanathnagar', 'Moosapet', 'Chandanagar', 'Nizampet',
  'Bachupally', 'Attapur', 'Narayanguda', 'Kachiguda', 'Secunderabad Cantonment', 'Saroornagar',
  // Delhi
  'Connaught Place', 'Karol Bagh', 'Lajpat Nagar', 'Vasant Kunj', 'Vasant Vihar', 'Janakpuri', 'Pitampura', 'Mayur Vihar',
  'Preet Vihar', 'Laxmi Nagar', 'Rajouri Garden', 'Punjabi Bagh', 'Hauz Khas', 'Greater Kailash', 'Defence Colony', 'Malviya Nagar',
  'Chanakyapuri', 'Paharganj', 'Chandni Chowk', 'Shahdara', 'Patel Nagar', 'Kalkaji', 'Okhla', 'Jasola', 'Sarita Vihar', 'Nehru Place',
  'Shalimar Bagh', 'Tilak Nagar', 'Uttam Nagar', 'Vikaspuri', 'Paschim Vihar', 'Mehrauli', 'Munirka', 'Mukherjee Nagar', 'Kamla Nagar',
  'Daryaganj', 'Jangpura', 'Nizamuddin', 'Rajendra Place', 'Ashok Vihar', 'Narela', 'Najafgarh', 'Burari',
  'Safdarjung Enclave', 'Sarojini Nagar', 'Dilshad Garden', 'Yamuna Vihar', 'Indirapuram',
  // Kolkata
  'Ballygunge', 'Gariahat', 'Tollygunge', 'Behala', 'Jadavpur', 'Shyambazar', 'Bhowanipore',
  'Bhawanipur', 'Alipore', 'Garia', 'Sealdah', 'Baguiati', 'Belgharia', 'Dakshineswar', 'Kalighat', 'Entally',
  'Beleghata', 'Sonarpur', 'Santoshpur', 'Jodhpur Park', 'New Alipore', 'Rajarhat', 'Kankurgachi', 'Maniktala',
  'Shibpur', 'Thakurpukur', 'Barisha',
  // Pune
  'Kothrud', 'Aundh', 'Baner', 'Wakad', 'Hinjewadi', 'Hinjawadi', 'Viman Nagar', 'Koregaon Park', 'Kalyani Nagar', 'Hadapsar', 'Kharadi',
  'Magarpatta', 'Deccan Gymkhana', 'Pimpri', 'Chinchwad', 'Pimple Saudagar', 'Katraj', 'Kondhwa', 'Wanowrie', 'Bibwewadi',
  'Yerawada', 'Yerwada', 'Swargate', 'Erandwane', 'Warje', 'Bavdhan', 'Undri', 'Nigdi', 'Akurdi', 'Bhosari', 'Sadashiv Peth',
  'Kasba Peth', 'Shivaji Nagar', 'Dhankawadi', 'Wagholi', 'Balewadi', 'Sinhagad Road',
];

/** Cities abroad that the records of people in India commonly name. */
export const PLACES_ABROAD: readonly string[] = [
  'San Francisco', 'Los Angeles', 'New York', 'New Jersey', 'Singapore', 'Melbourne', 'Toronto', 'Chicago', 'Houston', 'Seattle',
  'Atlanta', 'London', 'Sydney', 'Boston', 'Dallas', 'Dubai', 'Abu Dhabi', 'Sharjah', 'Doha', 'Riyadh', 'Jeddah', 'Kuwait City',
  'Bahrain', 'Kathmandu', 'Colombo', 'Dhaka', 'Auckland', 'Birmingham', 'Manchester', 'Leicester', 'Frankfurt', 'Kuala Lumpur',
  'Edinburgh', 'Glasgow', 'Brisbane', 'Vancouver', 'Calgary', 'Mississauga', 'Brampton', 'Jersey City', 'San Jose', 'Fremont',
  'Denver', 'Detroit', 'Philadelphia', 'Hong Kong', 'Tokyo', 'Paris', 'Berlin', 'Munich', 'Amsterdam', 'Zurich', 'Geneva', 'Nairobi',
  'Johannesburg', 'Durban', 'Kampala', 'Dar es Salaam', 'Bangkok', 'Jakarta', 'Manila', 'Karachi', 'Lahore', 'Islamabad', 'Chittagong',
];

/**
 * Medical and food names that contain a place but say nothing about where anyone lives: they stay as
 * written ("What is the Bombay blood group?", "Is Madras eye contagious?").
 */
export const PLACE_IDIOMS: readonly string[] = [
  'Bombay blood group', 'Bombay blood', 'Bombay phenotype', 'Bombay duck', 'Bombay mix', 'Bombay rava', 'Madras eye', 'Madras curry',
  'Madras onion', 'Delhi belly', 'Delhi boil', 'Mysore pak', 'Mysore bonda', 'Mysore masala', 'Mysore dosa', 'Mysore rasam',
  'Mysore sandal', 'Shimla mirch', 'Mangalore buns', 'Mangalore bajji', 'Lyme disease', 'Stockholm syndrome', 'West Nile',
  'Japanese encephalitis', 'Kyasanur forest disease', 'Darjeeling tea', 'Nagpur orange', 'Agra petha', 'Dharwad peda', 'Dharwad pedha',
  'Plaster of Paris', 'Paris syndrome', 'Hong Kong flu', 'Glasgow coma scale', 'Glasgow-Blatchford', 'Glasgow Blatchford',
  'New York Heart Association', 'Philadelphia chromosome', 'Philadelphia collar', 'Edinburgh postnatal depression scale',
  'Edinburgh claudication', 'Boston bowel preparation scale', 'Boston naming test', 'Boston brace', 'Seattle heart failure model',
  'Denver developmental', 'Denver shunt', 'Manchester triage', 'Manchester repair', 'Chicago classification', 'Atlanta classification',
  'Tokyo guidelines', 'Berlin definition', 'Berlin heart', 'Amsterdam criteria', 'Sydney system', 'Geneva score', 'Dallas criteria',
  'Tirupati laddu', 'Bangalore blue', 'Ooty varkey', 'Madurai malli', 'Jaipur foot', 'Jaipur knee',
];

/**
 * Words that, right after a place, make it the name of a disease, sign, score or rule rather than where
 * someone is: "Glasgow coma scale", "Atlanta classification", "Philadelphia chromosome".
 */
export const PLACE_TERM_AFTER: readonly string[] = [
  'syndrome', 'disease', 'encephalitis', 'virus', 'phenotype', 'criteria', 'classification', 'definition', 'guidelines', 'scale',
  'score', 'collar', 'chromosome', 'triage', 'protocol', 'rules',
];

/**
 * Words Indian languages put after a place, written apart ("Thanjavur la", "Kottayam il ninnu",
 * "Delhi mein") or joined to it ("Chennaila", "Hyderabadlo"). Joined ones are split off the place.
 */
export const POSTPOSITIONS: readonly string[] = [
  'ilninnu', 'ninnu', 'nundi', 'ukku', 'kku', 'mein', 'inda', 'alli', 'yil', 'il', 'la', 'le', 'me', 'lo', 'ku', 'ki', 'ke', 'se', 'ge',
];
