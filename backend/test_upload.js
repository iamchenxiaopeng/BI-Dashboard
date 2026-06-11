const http = require('http');
const fs = require('fs');

const base64Content = fs.readFileSync(__dirname + '/test_upload_base64.txt', 'utf8').trim();
const postData = JSON.stringify({
  filename: 'test_upload.csv',
  content: base64Content
});

const options = {
  hostname: 'localhost',
  port: 3001,
  path: '/api/datasources/upload-content',
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(postData)
  }
};

const req = http.request(options, (res) => {
  let data = '';
  res.on('data', (chunk) => { data += chunk; });
  res.on('end', () => {
    console.log('Status:', res.statusCode);
    console.log('Response:', data);
  });
});

req.on('error', (e) => {
  console.error('Error:', e.message);
  process.exit(1);
});

req.write(postData);
req.end();
