-- Mavjud kategoriyalar ranglarini yangi neon (Tron) palitraga o'tkazish.
-- Bir marta SQL Editor'da Run qiling. Foydalanuvchi o'zi tanlagan boshqa ranglarga tegmaydi.
update categories set color = case upper(color)
    when '#F59E0B' then '#FFC23D'
    when '#3B82F6' then '#2F7BFF'
    when '#8B5CF6' then '#7B61FF'
    when '#14B8A6' then '#00D1B2'
    when '#06B6D4' then '#00E5FF'
    when '#EC4899' then '#38BDF8'
    when '#EF4444' then '#FF4D4D'
    when '#A855F7' then '#5B6CFF'
    when '#6366F1' then '#4F8BFF'
    when '#84CC16' then '#B6FF3B'
    when '#F97316' then '#FF8A1F'
    when '#64748B' then '#7A90A8'
    when '#10B981' then '#2BFFB8'
    when '#22C55E' then '#00FF9C'
    when '#0EA5E9' then '#00B8FF'
    else color end
where upper(color) in ('#F59E0B', '#3B82F6', '#8B5CF6', '#14B8A6', '#06B6D4', '#EC4899', '#EF4444', '#A855F7', '#6366F1', '#84CC16', '#F97316', '#64748B', '#10B981', '#22C55E', '#0EA5E9');
