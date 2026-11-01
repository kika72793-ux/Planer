import { deflateSync } from 'node:zlib';
import { expect, test } from '@playwright/test';

const TABLICA_CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc = (b: Buffer) => {
  let c = 0xffffffff;
  for (const x of b) c = (TABLICA_CRC[(c ^ x) & 0xff] as number) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
function kawalek(typ: string, dane: Buffer): Buffer {
  const d = Buffer.concat([Buffer.from(typ, 'ascii'), dane]);
  const dl = Buffer.alloc(4);
  dl.writeUInt32BE(dane.length);
  const s = Buffer.alloc(4);
  s.writeUInt32BE(crc(d));
  return Buffer.concat([dl, d, s]);
}
/** Mały PNG RGB w jednym kolorze (generowany w teście). */
function png(szer: number, wys: number): Buffer {
  const naglowek = Buffer.alloc(13);
  naglowek.writeUInt32BE(szer, 0);
  naglowek.writeUInt32BE(wys, 4);
  naglowek[8] = 8;
  naglowek[9] = 2;
  const wiersz = Buffer.concat([Buffer.from([0]), Buffer.alloc(szer * 3, 0x80)]);
  const surowe = Buffer.concat(Array.from({ length: wys }, () => wiersz));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    kawalek('IHDR', naglowek),
    kawalek('IDAT', deflateSync(surowe)),
    kawalek('IEND', Buffer.alloc(0)),
  ]);
}

test('podkład: wczytanie obrazu pojawia się w rzucie, kalibracja zmienia skalę', async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, 'kalibracja myszą tylko na komputerze');
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await page
    .getByTestId('wybor-podkladu')
    .setInputFiles({ name: 'rzut.png', mimeType: 'image/png', buffer: png(100, 50) });
  const obraz = page.getByTestId('podklad-rzutu');
  await expect(obraz).toBeAttached();
  await expect(obraz).toHaveAttribute('href', /^data:image\//);
  const skala0 = Number(await obraz.getAttribute('data-skala'));
  expect(skala0).toBeCloseTo(100, 5); // 10 m na 100 px

  await page.getByRole('button', { name: 'Kalibruj skalę' }).click();
  const rzut = page.getByTestId('rzut');
  const box = await rzut.boundingBox();
  if (!box) throw new Error('brak rzutu');
  const kamera = Number(await rzut.getAttribute('data-skala'));
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  await page.mouse.click(cx - 50, cy);
  await page.mouse.click(cx + 50, cy);
  await expect(page.getByTestId('kalibracja').locator('circle')).toHaveCount(2);
  const pole = page.getByLabel('Rzeczywista odległość');
  await pole.focus();
  await expect(pole).toHaveValue('0,00');
  await pole.fill('5');
  await pole.press('Enter');
  // 100 px ekranu = 100 / kamera mm świata; ma być 5000 mm.
  const oczekiwana = (skala0 * 5000) / (100 / kamera);
  await expect
    .poll(async () => Number(await obraz.getAttribute('data-skala')))
    .toBeCloseTo(oczekiwana, -1);
  await expect(page.getByTestId('kalibracja')).toHaveCount(0);

  // Scena 3D z podkładem i zdjęciem domu wczytuje się bez błędów.
  const bledy: string[] = [];
  page.on('pageerror', (e) => bledy.push(e.message));
  await page
    .getByTestId('wybor-zdjecia')
    .setInputFiles({ name: 'dom.png', mimeType: 'image/png', buffer: png(80, 60) });
  await expect(page.getByTestId('panel-zdjecia')).toBeVisible();
  await page.getByRole('button', { name: '3D', exact: true }).click();
  await expect(page.getByTestId('scena-3d')).toBeVisible();
  await page.waitForTimeout(500);
  expect(bledy).toEqual([]);
  await page.getByRole('button', { name: '2D', exact: true }).click();

  await page.getByRole('button', { name: 'Usuń podkład' }).click();
  await expect(obraz).toHaveCount(0);
});
