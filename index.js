const TelegramBot = require('node-telegram-bot-api');
const fs = require('fs');
const path = require('path');
const chokidar = require('chokidar');

// ใส่ Token ของบอทที่นี่
const BOT_TOKEN = '8403984783:AAHUHe0JwgMA2mM99jN5gZC_-jelhxvHyKQ';

// ใส่ Chat ID ของกลุ่มที่อนุญาตให้บอททำงาน (สามารถใส่หลาย ID ได้)
const ALLOWED_CHAT_IDS = [
  -1003246051407,  // เปลี่ยนเป็น Chat ID ของกลุ่มคุณ
  -1009876543210   // สามารถเพิ่ม Chat ID อื่นๆ ได้
];

const bot = new TelegramBot(BOT_TOKEN, { polling: true });

// เก็บคำสั่งทั้งหมด
const commands = {
  general: new Map(),
  auto: new Map()
};

// ฟังก์ชันตรวจสอบว่าเป็นกลุ่มที่อนุญาตหรือไม่
function isAllowedChat(chatId) {
  return ALLOWED_CHAT_IDS.includes(chatId);
}

// ฟังก์ชันสร้างโฟลเดอร์อัตโนมัติ
function ensureDirectoryExists(dirPath) {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
    console.log(`📁 สร้างโฟลเดอร์: ${dirPath}`);
    return true;
  }
  return false;
}

// ฟังก์ชันโหลดคำสั่งเดี่ยว
function loadSingleCommand(filePath, commandType) {
  const fileName = path.basename(filePath);
  
  // ลบ cache เก่าออก (สำคัญสำหรับ hot reload)
  const resolvedPath = path.resolve(filePath);
  delete require.cache[resolvedPath];
  
  try {
    // อ่านไฟล์เพื่อตรวจสอบก่อน
    const fileContent = fs.readFileSync(filePath, 'utf8');
    
    // ตรวจสอบว่ามีคำที่ไม่รองรับใน Node.js หรือไม่
    const unsupportedAPIs = ['File', 'Blob', 'FormData'];
    const hasUnsupportedAPI = unsupportedAPIs.some(api => {
      const regex = new RegExp(`\\bnew\\s+${api}\\b`, 'g');
      return regex.test(fileContent);
    });
    
    if (hasUnsupportedAPI) {
      console.error(`❌ ${fileName} ใช้ Web API ที่ไม่รองรับใน Node.js (File, Blob, FormData)`);
      console.warn(`💡 แนะนำ: ใช้ 'form-data' package แทน หรือใช้ fs.createReadStream()`);
      return false;
    }
    
    const command = require(resolvedPath);
    
    if (command.name && command.execute) {
      commands[commandType].set(command.name, command);
      console.log(`✅ โหลดคำสั่ง: ${command.name} (${commandType}) [${fileName}]`);
      return true;
    } else {
      console.warn(`⚠️ คำสั่ง ${fileName} ไม่มี name หรือ execute function`);
      return false;
    }
  } catch (error) {
    console.error(`❌ ไม่สามารถโหลดคำสั่ง ${fileName}:`, error.message);
    
    // แสดง stack trace ถ้ามีเพื่อช่วย debug
    if (error.stack) {
      const stackLines = error.stack.split('\n').slice(0, 3);
      console.error('   ' + stackLines.join('\n   '));
    }
    
    return false;
  }
}

// ฟังก์ชันลบคำสั่ง
function unloadCommand(filePath, commandType) {
  const fileName = path.basename(filePath);
  const resolvedPath = path.resolve(filePath);
  
  // ลบจาก cache
  delete require.cache[resolvedPath];
  
  // หา command name และลบออก
  for (const [name, command] of commands[commandType]) {
    try {
      const folderName = commandType === 'general' ? 'commands' : 'auto-commands';
      const commandPath = path.resolve(__dirname, folderName, `${name}.js`);
      
      if (commandPath === resolvedPath) {
        commands[commandType].delete(name);
        console.log(`🗑️ ลบคำสั่ง: ${name} (${commandType}) [${fileName}]`);
        break;
      }
    } catch (err) {
      // ข้ามถ้าเกิด error
    }
  }
}

// โหลดคำสั่งทั้งหมดจากโฟลเดอร์
function loadCommands(folderName, commandType) {
  const folderPath = path.join(__dirname, folderName);
  
  // สร้างโฟลเดอร์ถ้ายังไม่มี
  ensureDirectoryExists(folderPath);

  const files = fs.readdirSync(folderPath).filter(file => file.endsWith('.js'));
  
  let successCount = 0;
  for (const file of files) {
    const filePath = path.join(folderPath, file);
    if (loadSingleCommand(filePath, commandType)) {
      successCount++;
    }
  }
  
  return successCount;
}

// ตั้งค่า Hot Reload - เฝ้าดูการเปลี่ยนแปลงในโฟลเดอร์คำสั่ง
function setupHotReload() {
  const commandsPath = path.join(__dirname, 'commands');
  const autoCommandsPath = path.join(__dirname, 'auto-commands');
  
  // สร้างโฟลเดอร์ถ้ายังไม่มี
  ensureDirectoryExists(commandsPath);
  ensureDirectoryExists(autoCommandsPath);
  
  // เฝ้าดูโฟลเดอร์คำสั่งทั่วไป
  const commandsWatcher = chokidar.watch(commandsPath, {
    ignored: /(^|[\/\\])\../, // ignore dotfiles
    persistent: true,
    ignoreInitial: true
  });

  commandsWatcher
    .on('add', filePath => {
      if (path.extname(filePath) === '.js') {
        console.log(`\n🆕 ตรวจพบไฟล์ใหม่: ${path.basename(filePath)}`);
        loadSingleCommand(filePath, 'general');
      }
    })
    .on('change', filePath => {
      if (path.extname(filePath) === '.js') {
        console.log(`\n🔄 ไฟล์มีการเปลี่ยนแปลง: ${path.basename(filePath)}`);
        loadSingleCommand(filePath, 'general');
      }
    })
    .on('unlink', filePath => {
      if (path.extname(filePath) === '.js') {
        console.log(`\n🗑️ ไฟล์ถูกลบ: ${path.basename(filePath)}`);
        unloadCommand(filePath, 'general');
      }
    });

  // เฝ้าดูโฟลเดอร์คำสั่งอัตโนมัติ
  const autoCommandsWatcher = chokidar.watch(autoCommandsPath, {
    ignored: /(^|[\/\\])\../,
    persistent: true,
    ignoreInitial: true
  });

  autoCommandsWatcher
    .on('add', filePath => {
      if (path.extname(filePath) === '.js') {
        console.log(`\n🆕 ตรวจพบไฟล์ใหม่: ${path.basename(filePath)}`);
        loadSingleCommand(filePath, 'auto');
      }
    })
    .on('change', filePath => {
      if (path.extname(filePath) === '.js') {
        console.log(`\n🔄 ไฟล์มีการเปลี่ยนแปลง: ${path.basename(filePath)}`);
        loadSingleCommand(filePath, 'auto');
      }
    })
    .on('unlink', filePath => {
      if (path.extname(filePath) === '.js') {
        console.log(`\n🗑️ ไฟล์ถูกลบ: ${path.basename(filePath)}`);
        unloadCommand(filePath, 'auto');
      }
    });

  console.log('👀 Hot Reload เปิดใช้งานแล้ว - คำสั่งใหม่จะถูกโหลดอัตโนมัติ\n');
}

// สร้างโฟลเดอร์ downloads
ensureDirectoryExists(path.join(__dirname, 'downloads'));

// โหลดคำสั่งทั้งหมด
const generalCount = loadCommands('commands', 'general');
const autoCount = loadCommands('auto-commands', 'auto');

// เปิดใช้งาน Hot Reload
setupHotReload();

console.log('\n🤖 บอทกำลังทำงาน...');
console.log(`📋 คำสั่งทั่วไป: ${generalCount}/${commands.general.size} คำสั่ง`);
console.log(`⚙️ คำสั่งอัตโนมัติ: ${autoCount}/${commands.auto.size} คำสั่ง`);
console.log(`🔒 กลุ่มที่อนุญาต: ${ALLOWED_CHAT_IDS.length} กลุ่ม\n`);

// จัดการข้อความทั่วไป (สำหรับคำสั่งอัตโนมัติ และ conversation commands)
bot.on('message', async (msg) => {
  const chatId = msg.chat.id;
  
  // ตรวจสอบว่าเป็นกลุ่มที่อนุญาตหรือไม่
  if (!isAllowedChat(chatId)) {
    return; // ไม่ตอบสนองหากไม่ใช่กลุ่มที่อนุญาต
  }

  // *** จัดการ new_chat_members (สมาชิกใหม่เข้ากลุ่ม) ***
  if (msg.new_chat_members && msg.new_chat_members.length > 0) {
    for (const [name, command] of commands.auto) {
      try {
        if (command.event === 'new_chat_members') {
          await command.execute(bot, msg);
          break; // ใช้แค่คำสั่งแรกที่ตรงกัน
        }
      } catch (error) {
        console.error(`❌ Error in auto command ${name} (new_chat_members):`, error);
        bot.sendMessage(chatId, `❌ เกิดข้อผิดพลาด: ${error.message}`);
      }
    }
    return; // หยุดการประมวลผลต่อ
  }

  // ตรวจสอบคำสั่งอัตโนมัติ (pattern-based)
  for (const [name, command] of commands.auto) {
    try {
      if (command.pattern && command.pattern.test(msg.text || '')) {
        await command.execute(bot, msg);
        break;
      }
    } catch (error) {
      console.error(`❌ Error in auto command ${name}:`, error);
      bot.sendMessage(chatId, `❌ เกิดข้อผิดพลาด: ${error.message}`);
    }
  }
  
  // ส่งข้อความทุกอันไปยังคำสั่งทั่วไปด้วย (สำหรับ conversation-based commands)
  // แต่ไม่ส่งถ้าเป็นคำสั่ง / ที่จะถูกจัดการใน onText
  if (!msg.text || !msg.text.startsWith('/')) {
    for (const [name, command] of commands.general) {
      try {
        // ให้คำสั่งตัดสินใจเองว่าจะจัดการข้อความนี้หรือไม่
        if (typeof command.handleMessage === 'function') {
          const handled = await command.handleMessage(bot, msg);
          if (handled) break; // ถ้าคำสั่งจัดการแล้ว ไม่ต้องส่งต่อ
        }
      } catch (error) {
        console.error(`❌ Error in command ${name} handleMessage:`, error);
      }
    }
  }
});

// จัดการคำสั่งทั่วไป (ขึ้นต้นด้วย /)
bot.onText(/^\/(.+)/, async (msg, match) => {
  const chatId = msg.chat.id;
  
  // ตรวจสอบว่าเป็นกลุ่มที่อนุญาตหรือไม่
  if (!isAllowedChat(chatId)) {
    return; // ไม่ตอบสนองหากไม่ใช่กลุ่มที่อนุญาต
  }

  const commandName = match[1].split(' ')[0].split('@')[0];
  const command = commands.general.get(commandName);

  if (command) {
    try {
      // ส่ง commands object เข้าไปด้วย
      await command.execute(bot, msg, commands);
    } catch (error) {
      console.error(`❌ Error in command ${commandName}:`, error);
      bot.sendMessage(chatId, `❌ เกิดข้อผิดพลาด: ${error.message}`);
    }
  }
});

// จัดการ error
bot.on('polling_error', (error) => {
  console.error('Polling error:', error.code);
});

// Export bot และ commands
module.exports = { bot, commands };