import express from 'express';
import { YemotRouter } from 'yemot-router2';

const MODEL = process.env.GEMINI_MODEL || 'gemini-3.7-flash';

// מספרים מורשים, מופרדים בפסיקים. ריק = כולם
const ALLOWED = (process.env.ALLOWED_PHONES || '').split(',').map(s => s.trim()).filter(Boolean);
const DAILY_LIMIT = Number(process.env.DAILY_LIMIT || 20); // שאלות ביום למתקשר
const usage = new Map(); // נשמר בזיכרון, מתאפס בהפעלה מחדש

const SYSTEM = `אתה עוזר בקו טלפון לציבור שומר תורה ומצוות.
ענה בעברית פשוטה, בשלושה משפטים לכל היותר, בלי סימנים מיוחדים ובלי רשימות.
שמור על לשון נקיה וצניעות. בנושאים אישיים או אינטימיים, ובשאלות שמערערות על יסודות האמונה,
אמור בנימוס שאינך עוסק בכך והפנה לרב.
אל תפסוק הלכה. בסכנת חיים הפנה מיד לטלפון 101.`;

const say = data => [{ type: 'text', data }];
const clean = { removeInvalidChars: true };

const router = YemotRouter({ printLog: true });

router.get('/', async (call) => {
  if (ALLOWED.length && !ALLOWED.includes(call.phone)) {
    return call.id_list_message(say('המספר אינו מורשה'), clean);
  }

  const history = [];
  let prompt = 'שלום, אנא שאל את שאלתך';

  while (true) {
    const question = await call.read(say(prompt), 'stt', clean);

    const key = `${call.phone}:${new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' })}`;
    const count = usage.get(key) || 0;
    if (count >= DAILY_LIMIT) {
      return call.id_list_message(say('הגעת למכסה היומית, להתראות'), clean);
    }
    usage.set(key, count + 1);

    history.push({ role: 'user', content: question });
    try {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
        signal: AbortSignal.timeout(15000),
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: SYSTEM }] },
          contents: history.map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] }))
        })
      });
      if (!res.ok) throw new Error(`Gemini ${res.status}: ${await res.text()}`);
      const json = await res.json();
      const answer = (json.candidates?.[0]?.content?.parts || []).filter(p => !p.thought).map(p => p.text || '').join(' ').trim();
      if (!answer) throw new Error('empty answer');
      history.push({ role: 'assistant', content: answer });
      prompt = `${answer} לשאלה נוספת דבר עכשיו`;
    } catch (err) {
      console.error(err);
      history.pop();
      prompt = 'אירעה תקלה, אנא שאל שוב';
    }
  }
});

const app = express();
app.use('/yemot', router);
app.listen(process.env.PORT || 3000);
