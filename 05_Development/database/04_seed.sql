-- Starting data: catalogue only. Brands and MRPs below come from the sample BEVCO bills used to design the format.
-- More brands and MRPs are added later (Products screen or the price list worksheet).

insert into licences(id,code,name,tp_form,tp_prefix,depot) values
 (1,'CS_IML','CS & CFS Off & On Licence (IML)','Form 5','tCSDR','Jalpaiguri Standalone IML Depot'),
 (2,'FL_OFF','Supplementary FL Off Licence','Form 3','tFLDR','Jalpaiguri Depot');

insert into pack_types(grp,size_ml,bottles_per_case) values
 ('IML',600,20),('IML',300,40),('IML',750,12),('IML',375,24),('IML',180,48),
 ('SPIRIT',750,12),('SPIRIT',375,24),('SPIRIT',180,48),('SPIRIT',500,18),
 ('WINE',330,24),('WINE',500,24),
 ('BEER',650,12),('BEER',500,24),('BEER',330,24);

insert into categories(name,grp,sort_order) values
 ('IML','IML',1),('Whisky','SPIRIT',2),('Rum','SPIRIT',3),('Vodka','SPIRIT',4),('Gin','SPIRIT',5),
 ('OSBI Whisky','SPIRIT',6),('OS Whisky','SPIRIT',7),('Wine','WINE',8),('Beer','BEER',9);

insert into excise_heads(code,label,sort_order) values
 ('IF-01','Indian-made foreign liquor: Whisky',1),('IF-02','Indian-made foreign liquor: Rum',2),('IF-03','Indian-made foreign liquor: Vodka',3),
 ('IF-04','Indian-made foreign liquor: Brandy',4),('IF-05','Indian-made foreign liquor: Gin & Liqueurs',5),
 ('OI-06','OSBI: Whisky',6),('OI-07','OSBI: Rum',7),('OI-08','OSBI: Vodka',8),('OI-09','OSBI: Brandy',9),('OI-10','OSBI: Gin & Liqueurs',10),
 ('OS-11','OS: Whisky',11),('OS-12','OS: Rum',12),('OS-13','OS: Vodka',13),('OS-14','OS: Brandy',14),('OS-15','OS: Gin & Liqueurs',15),
 ('SS-16','Wines',16),('SS-17','Low Alcoholic Beverages',17),
 ('BR-18','Beer made in India',18),('BR-19','Beer made in Bhutan',19),('BR-20','Beer made in Nepal',20),('BR-21','Beer manufactured overseas',21),
 ('IML-22','50 UP India Made Liquor',22),('IML-23','60 UP India Made Liquor',23),('IML-24','70 UP India Made Liquor (excise return only)',24),
 ('IML-25','80 UP India Made Liquor',25),('IML-26','25 UP India Made Liquor',26);

insert into banks(name) values ('SBI'),('Canara Bank'),('Central Bank of India');

-- BEVCO wallet starts at zero. On go-live day the owner sets the real opening balance and date:
--   update wallet_opening set as_of_date = 'YYYY-MM-DD', amount = <balance> where id = 1;
insert into wallet_opening(id,as_of_date,amount) values (1,current_date,0);

-- Catalogue only: a few brands and MRPs to start with (taken from sample bills).
-- No purchases, no stock, no bank entries: every balance and count starts at zero.
insert into brands(category_id,name,iml_strength) values
 ((select id from categories where name='IML'),'TOP 10 PREMIUM WHISKY','50 UP'),
 ((select id from categories where name='Whisky'),'Sterling Reserve B7 Finest Blended Whisky',null),
 ((select id from categories where name='Whisky'),'Signature Premier Grain Whisky',null),
 ((select id from categories where name='Whisky'),'Royal Challenge Premium Gold Whisky',null),
 ((select id from categories where name='Rum'),'Old Monk Matured XXX Premium Rum Very Old Vatted',null),
 ((select id from categories where name='Whisky'),'McDowells No.1 Luxury Blended Whisky',null),
 ((select id from categories where name='Beer'),'Haywards Bold Strong Beer',null),
 ((select id from categories where name='Whisky'),'After Dark Blue Rare Grain Whisky Gift Pack',null),
 ((select id from categories where name='Beer'),'Budweiser Magnum Strong Beer',null),
 ((select id from categories where name='Vodka'),'Magic Moments Remix Smooth Green Apple Flavoured Vodka',null),
 ((select id from categories where name='Whisky'),'Sterling Reserve B7 Finest Blended Whisky GIFT PACK',null),
 ((select id from categories where name='Whisky'),'ICONIQ WHITE SPECIAL INTERNATIONAL GRAIN WHISKY',null),
 ((select id from categories where name='Whisky'),'MOUNTAIN OAK SUPERIOR GRAIN WHISKY',null),
 ((select id from categories where name='Beer'),'Budweiser Magnum Strong Beer- FIFA CLUB WORLD CUP 2025',null);

insert into products(brand_id,pack_type_id,mrp,is_extra) values
 ((select b.id from brands b join categories c on c.id=b.category_id where c.name='IML' and b.name='TOP 10 PREMIUM WHISKY'),(select id from pack_types where grp='IML' and size_ml=750),270,false),
 ((select b.id from brands b join categories c on c.id=b.category_id where c.name='IML' and b.name='TOP 10 PREMIUM WHISKY'),(select id from pack_types where grp='IML' and size_ml=180),70,false),
 ((select b.id from brands b join categories c on c.id=b.category_id where c.name='Whisky' and b.name='Sterling Reserve B7 Finest Blended Whisky'),(select id from pack_types where grp='SPIRIT' and size_ml=180),230,false),
 ((select b.id from brands b join categories c on c.id=b.category_id where c.name='Whisky' and b.name='Sterling Reserve B7 Finest Blended Whisky'),(select id from pack_types where grp='SPIRIT' and size_ml=375),420,false),
 ((select b.id from brands b join categories c on c.id=b.category_id where c.name='Whisky' and b.name='Signature Premier Grain Whisky'),(select id from pack_types where grp='SPIRIT' and size_ml=375),540,false),
 ((select b.id from brands b join categories c on c.id=b.category_id where c.name='Whisky' and b.name='Royal Challenge Premium Gold Whisky'),(select id from pack_types where grp='SPIRIT' and size_ml=750),800,false),
 ((select b.id from brands b join categories c on c.id=b.category_id where c.name='Whisky' and b.name='Royal Challenge Premium Gold Whisky'),(select id from pack_types where grp='SPIRIT' and size_ml=375),430,false),
 ((select b.id from brands b join categories c on c.id=b.category_id where c.name='Rum' and b.name='Old Monk Matured XXX Premium Rum Very Old Vatted'),(select id from pack_types where grp='SPIRIT' and size_ml=750),620,false),
 ((select b.id from brands b join categories c on c.id=b.category_id where c.name='Rum' and b.name='Old Monk Matured XXX Premium Rum Very Old Vatted'),(select id from pack_types where grp='SPIRIT' and size_ml=375),320,false),
 ((select b.id from brands b join categories c on c.id=b.category_id where c.name='Whisky' and b.name='McDowells No.1 Luxury Blended Whisky'),(select id from pack_types where grp='SPIRIT' and size_ml=375),370,false),
 ((select b.id from brands b join categories c on c.id=b.category_id where c.name='Whisky' and b.name='McDowells No.1 Luxury Blended Whisky'),(select id from pack_types where grp='SPIRIT' and size_ml=180),200,false),
 ((select b.id from brands b join categories c on c.id=b.category_id where c.name='Beer' and b.name='Haywards Bold Strong Beer'),(select id from pack_types where grp='BEER' and size_ml=500),130,false),
 ((select b.id from brands b join categories c on c.id=b.category_id where c.name='Whisky' and b.name='After Dark Blue Rare Grain Whisky Gift Pack'),(select id from pack_types where grp='SPIRIT' and size_ml=750),710,false),
 ((select b.id from brands b join categories c on c.id=b.category_id where c.name='Beer' and b.name='Budweiser Magnum Strong Beer'),(select id from pack_types where grp='BEER' and size_ml=650),200,false),
 ((select b.id from brands b join categories c on c.id=b.category_id where c.name='Vodka' and b.name='Magic Moments Remix Smooth Green Apple Flavoured Vodka'),(select id from pack_types where grp='SPIRIT' and size_ml=750),800,false),
 ((select b.id from brands b join categories c on c.id=b.category_id where c.name='Vodka' and b.name='Magic Moments Remix Smooth Green Apple Flavoured Vodka'),(select id from pack_types where grp='SPIRIT' and size_ml=375),420,false),
 ((select b.id from brands b join categories c on c.id=b.category_id where c.name='Vodka' and b.name='Magic Moments Remix Smooth Green Apple Flavoured Vodka'),(select id from pack_types where grp='SPIRIT' and size_ml=180),220,false),
 ((select b.id from brands b join categories c on c.id=b.category_id where c.name='Whisky' and b.name='McDowells No.1 Luxury Blended Whisky'),(select id from pack_types where grp='SPIRIT' and size_ml=750),710,false),
 ((select b.id from brands b join categories c on c.id=b.category_id where c.name='Whisky' and b.name='Sterling Reserve B7 Finest Blended Whisky GIFT PACK'),(select id from pack_types where grp='SPIRIT' and size_ml=750),780,false),
 ((select b.id from brands b join categories c on c.id=b.category_id where c.name='Whisky' and b.name='ICONIQ WHITE SPECIAL INTERNATIONAL GRAIN WHISKY'),(select id from pack_types where grp='SPIRIT' and size_ml=750),710,false),
 ((select b.id from brands b join categories c on c.id=b.category_id where c.name='Whisky' and b.name='ICONIQ WHITE SPECIAL INTERNATIONAL GRAIN WHISKY'),(select id from pack_types where grp='SPIRIT' and size_ml=375),370,false),
 ((select b.id from brands b join categories c on c.id=b.category_id where c.name='Whisky' and b.name='MOUNTAIN OAK SUPERIOR GRAIN WHISKY'),(select id from pack_types where grp='SPIRIT' and size_ml=375),360,false),
 ((select b.id from brands b join categories c on c.id=b.category_id where c.name='Beer' and b.name='Budweiser Magnum Strong Beer- FIFA CLUB WORLD CUP 2025'),(select id from pack_types where grp='BEER' and size_ml=500),150,false);
