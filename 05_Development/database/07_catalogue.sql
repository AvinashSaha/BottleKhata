-- BottleKhata product catalogue: the owner's final list (48 brands, 116 sizes). Safe to run once.
-- Keeps the sample brands already in the app (renamed to the short names, ids kept) and adds the rest.
-- Brands have a bill_name: the long name BEVCO prints on its bills, so the purchase screen still recognises them.
-- Rio Gold is a Wine (330 ml and 500 ml, 24 to a case), so wines get a 500 ml pack size.
-- products.case_size lets a single product override its pack's bottles per case, should one ever differ.

insert into pack_types(grp, size_ml, bottles_per_case) values ('WINE', 500, 24) on conflict (grp, size_ml) do nothing;
-- an earlier draft added a 330 ml spirit pack that is not needed; remove it if nothing uses it
delete from pack_types where grp = 'SPIRIT' and size_ml = 330 and not exists (select 1 from products p where p.pack_type_id = pack_types.id);

alter table brands add column if not exists bill_name text;
alter table products add column if not exists case_size int check (case_size > 0);   -- overrides the pack size's bottles per case

create or replace view v_products with (security_invoker = true) as
select p.id as product_id, c.name as category, c.grp, b.id as brand_id, b.name as brand,
       b.iml_strength, pt.size_ml, coalesce(p.case_size, pt.bottles_per_case) as bottles_per_case, p.mrp, p.excise_head, p.is_extra, p.active, b.bill_name
from products p
join brands b on b.id = p.brand_id
join categories c on c.id = b.category_id
join pack_types pt on pt.id = p.pack_type_id;

-- 1. sample brands: short name for display, long bill name kept for matching bills

update brands set name = 'Top 10', bill_name = 'TOP 10 PREMIUM WHISKY' where name = 'TOP 10 PREMIUM WHISKY' and category_id = (select id from categories where name = 'IML');
update brands set name = 'Sterling B7', bill_name = 'Sterling Reserve B7 Finest Blended Whisky' where name = 'Sterling Reserve B7 Finest Blended Whisky' and category_id = (select id from categories where name = 'Whisky');
update brands set name = 'Signature', bill_name = 'Signature Premier Grain Whisky' where name = 'Signature Premier Grain Whisky' and category_id = (select id from categories where name = 'Whisky');
update brands set name = 'Royal Challenge', bill_name = 'Royal Challenge Premium Gold Whisky' where name = 'Royal Challenge Premium Gold Whisky' and category_id = (select id from categories where name = 'Whisky');
update brands set name = 'Old Monk Rum', bill_name = 'Old Monk Matured XXX Premium Rum Very Old Vatted' where name = 'Old Monk Matured XXX Premium Rum Very Old Vatted' and category_id = (select id from categories where name = 'Rum');
update brands set name = 'McDowell''s No.1 Luxury', bill_name = 'McDowells No.1 Luxury Blended Whisky' where name = 'McDowells No.1 Luxury Blended Whisky' and category_id = (select id from categories where name = 'Whisky');
update brands set name = 'Hayward Strong', bill_name = 'Haywards Bold Strong Beer' where name = 'Haywards Bold Strong Beer' and category_id = (select id from categories where name = 'Beer');
update brands set name = 'After Dark', bill_name = 'After Dark Blue Rare Grain Whisky Gift Pack' where name = 'After Dark Blue Rare Grain Whisky Gift Pack' and category_id = (select id from categories where name = 'Whisky');
update brands set name = 'Budweiser Strong', bill_name = 'Budweiser Magnum Strong Beer' where name = 'Budweiser Magnum Strong Beer' and category_id = (select id from categories where name = 'Beer');
update brands set name = 'Magic Moment''s Apple', bill_name = 'Magic Moments Remix Smooth Green Apple Flavoured Vodka' where name = 'Magic Moments Remix Smooth Green Apple Flavoured Vodka' and category_id = (select id from categories where name = 'Vodka');
update brands set name = 'Iconiq White', bill_name = 'ICONIQ WHITE SPECIAL INTERNATIONAL GRAIN WHISKY' where name = 'ICONIQ WHITE SPECIAL INTERNATIONAL GRAIN WHISKY' and category_id = (select id from categories where name = 'Whisky');
update brands set name = 'Mountain Oak', bill_name = 'MOUNTAIN OAK SUPERIOR GRAIN WHISKY' where name = 'MOUNTAIN OAK SUPERIOR GRAIN WHISKY' and category_id = (select id from categories where name = 'Whisky');

-- 2. sample items that the final list replaces: hide them (nothing is deleted)
update products set active = false where brand_id in (select id from brands where name = 'Sterling Reserve B7 Finest Blended Whisky GIFT PACK');
update brands set active = false where name = 'Sterling Reserve B7 Finest Blended Whisky GIFT PACK';
update products set active = false where brand_id in (select id from brands where name = 'Budweiser Magnum Strong Beer- FIFA CLUB WORLD CUP 2025');
update brands set active = false where name = 'Budweiser Magnum Strong Beer- FIFA CLUB WORLD CUP 2025';

-- if an earlier draft put Rio Gold under Rum, hide that copy
update products set active = false where brand_id in (select b.id from brands b join categories c on c.id = b.category_id where c.name = 'Rum' and b.name = 'Rio Gold');
update brands set active = false where name = 'Rio Gold' and category_id = (select id from categories where name = 'Rum');

-- 3. the final list (one block, so the helper table lives on a single connection)
do $$
begin
create temp table _list(cat text, brand text, strength text, size_ml int, mrp numeric) on commit drop;
insert into _list values
('Whisky','McDowell''s No.1',null,750,670),
('Whisky','McDowell''s No.1',null,375,350),
('Whisky','McDowell''s No.1',null,180,190),
('Whisky','Officer''s Choice',null,750,520),
('Whisky','Officer''s Choice',null,375,270),
('Whisky','Officer''s Choice',null,180,140),
('Whisky','Imperial Blue',null,750,720),
('Whisky','Imperial Blue',null,375,370),
('Whisky','Imperial Blue',null,180,200),
('Whisky','Royal Stag',null,750,800),
('Whisky','Royal Stag',null,375,420),
('Whisky','Royal Stag',null,180,230),
('Whisky','Iconiq White',null,750,710),
('Whisky','Iconiq White',null,375,370),
('Whisky','Iconiq White',null,180,200),
('Whisky','Royal Challenge',null,750,800),
('Whisky','Royal Challenge',null,375,430),
('Whisky','Royal Challenge',null,180,230),
('Whisky','Blender''s Pride',null,750,1020),
('Whisky','Blender''s Pride',null,375,540),
('Whisky','Blender''s Pride',null,180,290),
('Whisky','Blender''s Pride Reserve',null,750,1220),
('Whisky','Blender''s Pride Reserve',null,375,650),
('Whisky','Blender''s Pride Reserve',null,180,350),
('Whisky','Signature',null,750,1020),
('Whisky','Signature',null,375,540),
('Whisky','Signature',null,180,290),
('Whisky','Antiquity',null,750,1190),
('Whisky','Antiquity',null,375,630),
('Whisky','McDowell''s No.1 Luxury',null,750,710),
('Whisky','McDowell''s No.1 Luxury',null,375,370),
('Whisky','McDowell''s No.1 Luxury',null,180,200),
('Whisky','Sterling B7',null,750,780),
('Whisky','Sterling B7',null,375,420),
('Whisky','Sterling B7',null,180,230),
('Whisky','Brothers & Co.',null,750,810),
('Whisky','Brothers & Co.',null,375,430),
('Whisky','Brothers & Co.',null,180,230),
('Whisky','Oaksmith Gold',null,750,1220),
('Whisky','Oaksmith Gold',null,375,650),
('Whisky','Oaksmith Gold',null,180,350),
('Whisky','Mountain Oak',null,750,700),
('Whisky','Mountain Oak',null,375,360),
('Whisky','Mountain Oak',null,180,200),
('Whisky','After Dark',null,750,710),
('Whisky','After Dark',null,375,360),
('Whisky','After Dark',null,180,200),
('Vodka','Magic Moment''s',null,750,710),
('Vodka','Magic Moment''s',null,375,370),
('Vodka','Magic Moment''s',null,180,200),
('Vodka','Magic Moment''s Apple',null,750,800),
('Vodka','Magic Moment''s Apple',null,375,420),
('Vodka','Magic Moment''s Apple',null,180,220),
('Gin','BL Gin',null,750,720),
('Gin','BL Gin',null,375,370),
('Gin','BL Gin',null,180,200),
('OSBI Whisky','100 Piper''s',null,750,1940),
('OSBI Whisky','100 Piper''s',null,375,1010),
('OSBI Whisky','100 Piper''s',null,180,550),
('OSBI Whisky','Teacher''s',null,750,1920),
('OSBI Whisky','Teacher''s',null,375,1010),
('OSBI Whisky','Teacher''s',null,180,530),
('OSBI Whisky','Black & White',null,750,1900),
('OSBI Whisky','Black & White',null,375,1000),
('OSBI Whisky','Black & White',null,180,530),
('OSBI Whisky','VAT 69',null,750,1790),
('OSBI Whisky','VAT 69',null,375,920),
('OSBI Whisky','VAT 69',null,180,510),
('OSBI Whisky','Black Dog',null,750,1840),
('OSBI Whisky','Black Dog',null,375,960),
('OSBI Whisky','Black Dog',null,180,510),
('OSBI Whisky','William Lawson',null,180,400),
('OS Whisky','Red Label',null,750,2050),
('OS Whisky','Red Label',null,375,1110),
('Rum','McDowell''s Rum',null,750,620),
('Rum','McDowell''s Rum',null,375,320),
('Rum','McDowell''s Rum',null,180,170),
('Rum','Old Monk Rum',null,750,620),
('Rum','Old Monk Rum',null,375,320),
('Rum','Old Monk Rum',null,180,170),
('Rum','Old Monk Gold',null,750,780),
('Rum','Old Monk Gold',null,375,410),
('Rum','Old Monk Gold',null,180,230),
('Rum','Old Monk Coffee',null,750,1120),
('Rum','Old Monk Coffee',null,375,590),
('Rum','Old Monk Coffee',null,180,330),
('Rum','McDowell''s Dark Rum',null,750,860),
('Rum','Xclamation Rum',null,750,960),
('Rum','Bacardi Limon',null,750,1020),
('Rum','Bacardi Limon',null,375,530),
('Rum','Bacardi Limon',null,180,290),
('Rum','Bacardi Mango Chilli',null,750,1020),
('Rum','Bacardi Mango Chilli',null,375,530),
('Rum','Bacardi Mango Chilli',null,180,290),
('Wine','Brocode',null,330,190),
('Wine','Rio Gold',null,330,190),
('Wine','Rio Gold',null,500,200),
('Beer','Kingfisher Strong',null,650,170),
('Beer','Kingfisher Strong',null,500,130),
('Beer','Tuborg',null,650,160),
('Beer','Carlsberg Strong',null,650,190),
('Beer','Budweiser Strong',null,650,200),
('Beer','Budweiser Strong',null,500,150),
('Beer','Hayward Strong',null,500,130),
('IML','Dynamic Blast','60 UP',600,170),
('IML','Dynamic Blast','60 UP',300,90),
('IML','Prakash 60','60 UP',600,170),
('IML','Prakash 60','60 UP',300,90),
('IML','Monalisa','60 UP',600,170),
('IML','Monalisa','60 UP',300,90),
('IML','Boss','60 UP',600,170),
('IML','Dynamic A1','80 UP',600,70),
('IML','Saki','80 UP',600,70),
('IML','Top 10','50 UP',750,270),
('IML','Top 10','50 UP',375,140),
('IML','Top 10','50 UP',180,70);

insert into brands(category_id, name, iml_strength)
select distinct c.id, l.brand, l.strength from _list l join categories c on c.name = l.cat
where not exists (select 1 from brands b where b.category_id = c.id and b.name = l.brand);

insert into products(brand_id, pack_type_id, mrp, is_extra)
select b.id, pt.id, l.mrp, (c.grp = 'SPIRIT' and l.size_ml = 500)
from _list l join categories c on c.name = l.cat
join brands b on b.category_id = c.id and b.name = l.brand
join pack_types pt on pt.grp = c.grp and pt.size_ml = l.size_ml
on conflict (brand_id, pack_type_id) do update set mrp = excluded.mrp, active = true;

end $$;

-- check: brands and sizes now active
select c.name as category, count(distinct b.id) as brands, count(p.id) as sizes
from products p join brands b on b.id = p.brand_id join categories c on c.id = b.category_id
where p.active and b.active group by c.name, c.sort_order order by c.sort_order;
