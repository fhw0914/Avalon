# V8 场景美术 / Scene artwork

## 素材来源 / Provenance

本项目为古堡议事厅、骑士圣殿、森林秘境、王廷庆典厅和夜色城堡分别生成了场景图。深色竞技场采用纯色背景。每张初稿的尺寸为 1672 × 941 像素。所有图像均为项目静态资源，由游戏站点直接提供。文件中没有玩家信息、真实人物肖像或外部素材链接。

The five scenes were commissioned as separate original generations with OpenAI image generation. A single source image yields all three responsive renditions of a given scene. The compact crop preserves the right-hand focal point. Filenames are relative to `public/art/themes/`.

## 文件体积 / Encoded file sizes

以下为实际文件字节数。桌面图为 `<name>.webp`，紧凑图为 `<name>-small.webp`，主题选择器缩略图为 `<name>-thumb.webp`。不同主题的织锦、树叶和石材细节会影响压缩后的大小。

| 场景 / Scene | Name | 1600 × 900 wide, bytes | 800 × 640 compact, bytes | 256 × 144 preview, bytes |
| --- | --- | ---: | ---: | ---: |
| 经典圆桌议事厅 / Council hall | `hall` | 145,194 | 63,284 | 4,988 |
| 圣殿 / Templar chapel | `temple` | 163,152 | 71,388 | 4,568 |
| 阿瓦隆森林 / Avalon grove | `forest` | 206,798 | 88,324 | 5,856 |
| 皇家宫廷 / Royal court | `palace` | 260,808 | 124,456 | 8,546 |
| 月夜古堡 / Moonlit keep | `night` | 49,550 | 22,566 | 1,722 |

## 生成提示词 / Prompts

Each request combined the following common art direction with its scene description. The compact and thumbnail files were resized, cropped and WebP-encoded after generation.

> Generate a single full-bleed wide landscape 16:9 environment painting for the game Avalon. Handcrafted high-end cinematic medieval environmental concept art, richly textured, lifelike, subtle painterly finish, grounded historical details. The left third of the framing should stay comparatively dark and visually calm for readable overlay; strong, legible silhouettes concentrated around the right two-thirds, recognisable even as a tiny thumbnail. No people, no text, no UI, no letters, no signatures, no modern objects. Full scene edge to edge, absolutely no frames.

### 经典圆桌议事厅 / Council hall

Classic council hall of King Arthur, intimate low camera at the lower edge of a genuine large circular dark oak round table, brass inlay with a central goblet lit by a group of candles, the perspective of its curved circular rim and chairs beyond unmistakable. Aesthetically striking medieval panelling, angled soaring gothic stone lancet windows on the far right behind the table. Slanting golden afternoon light between the ribbed columns, a few richly shadowed burgundy tapestries and old brass trim. Tone amber and dark hazelnut, deep yet luminous. Near left is the dark foreground stone and burnished oak curve, mid-right is the golden goblet and table. Golden shafts of light reveal the light dust; no overexposure.

### 圣殿 / Templar chapel

Solemn interior of an austere old knights' chapel, monumental bone-ivory ribbed pointed arch vaults and an elegant aisle lit by narrow cool windows, a large deep crimson processional banner with a simple golden cross on the right, antique limestone, small warm votive candles. Dark left arcade opening on the right to a shifting patch of crimson and ivory. Communal empty stone dais, distinctly religious ceremonial architecture. Painterly, quiet light and crisp architectural perspective, wide, no distortions.

### 阿瓦隆森林 / Avalon grove

Legendary Avalon after midnight in a misty oak grove with a tranquil water channel and the broken remains of an immense ring of ancient mossy standing stones near a mossy circular glade. Twisted black oak trees create a natural vaulted canopy. A bright pale moon framed by upper right branches sheds a wide pool of blue-green lunar light on the glade, gold fireflies only sparsely among ferns, rich emerald, teal, moonstone silver. A living place not a building. Darker gnarled oak on the left, luminous glade to the right. Grounded painterly realism, calm mystery.

### 皇家宫廷 / Royal court

An ornate, brightly lit medieval royal audience chamber, exquisite massive sapphire-blue and ruby-red embroidered silk wall tapestries, rich gold leaf embossed against ultramarine, carved oak beams with gilded painted bosses, tall daylit windows mostly at right, polished honey-toned stone floor, gilded throne on shallow steps at right behind a small ceremonial round table. Distant light and saturated jewel colors; festive textured regal splendour and grand architectural depth, sharp central silhouette, strongly distinct from a shadowy stone chapel or military hall. Darker near left side is shadowed wooden panelling and embroidered velvet.

### 月夜古堡 / Moonlit keep

An exterior night view of an almost empty medieval island fortress. Silhouette of a single angular Norman stone keep and a slender round turret on the far hillside, clear luminous silver moon in the upper right, cool cool moonlight on slate and wet parapets. Two tiny amber windows, a thin lake horizontal light reflection. Distinct simple deliberate forms, very dark navy and pewter monochromatic palette, sober elegantly controlled flattened composition and long areas of unbroken shadow to facilitate competitive gameplay. Dark unlit crenellations in the lower left, no indoor light, no trees dominating the composition, restrained moonlit chiaroscuro.
