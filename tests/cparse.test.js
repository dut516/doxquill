'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseDeclaration } = require('../src/cparse');

const P = (src, line = 0) => parseDeclaration(src.replace(/^\n/, '').split('\n'), line);
const sig = (d) => `${d.kind} ${d.name} ret=${d.returnType} (${d.params.map((p) => p.name).join(',')})${d.tparams.length ? ' <' + d.tparams.join(',') + '>' : ''}${d.isCtor ? ' ctor' : ''}${d.isDtor ? ' dtor' : ''}`;

const cases = [
  ['int add(int a, int b);', 'function add ret=int (a,b)'],
  ['void reset(void) {', 'function reset ret=void ()'],
  ['static inline const char* name_of(const struct node *n, size_t len) {', 'function name_of ret=const char* (n,len)'],
  ['std::vector<std::pair<int, std::string>> split(const std::string& s, char sep = \',\');', 'function split ret=std::vector<std::pair<int, std::string>> (s,sep)'],
  ['template <typename T, class U = int, int N>\nT clamp(T v, U lo, U hi);', 'function clamp ret=T (v,lo,hi) <T,U,N>'],
  ['template<typename... Args>\nvoid log(const char* fmt, Args&&... args);', 'function log ret=void (fmt,args) <Args>'],
  ['virtual bool equals(const Shape& other) const override = 0;', 'function equals ret=bool (other)'],
  ['explicit Widget(int w, int h);', 'function Widget ret=null (w,h) ctor'],
  ['Widget::Widget(int w, int h) : w_(w), h_(h) {', 'function Widget ret=null (w,h) ctor'],
  ['~Widget();', 'function ~Widget ret=null () dtor'],
  ['Widget::~Widget() noexcept {', 'function ~Widget ret=null () dtor'],
  ['bool operator==(const Point& a, const Point& b);', 'function operator== ret=bool (a,b)'],
  ['Point& operator+=(const Point& rhs);', 'function operator+= ret=Point& (rhs)'],
  ['int operator()(int x) const;', 'function operator() ret=int (x)'],
  ['auto make_id(int seed) -> std::uint64_t;', 'function make_id ret=std::uint64_t (seed)'],
  ['[[nodiscard]] constexpr int square(int x) noexcept { return x * x; }', 'function square ret=int (x)'],
  ['void sort(int *arr, size_t n, int (*cmp)(const void *, const void *));', 'function sort ret=void (arr,n,cmp)'],
  ['void fill(int grid[3][3], int value);', 'function fill ret=void (grid,value)'],
  ['int printf(const char *fmt, ...);', 'function printf ret=int (fmt,...)'],
  ['void unnamed(int, const char*);', 'function unnamed ret=void (,)'],
  ['__global__ void kernel(float* out, const float* in, int n) {', 'function kernel ret=void (out,in,n)'],
  ['int\nlong_signature(\n    int first,   // the first\n    int second  /* the second */\n) {', 'function long_signature ret=int (first,second)'],
  ['#define MAX(a, b) ((a) > (b) ? (a) : (b))', 'macro MAX ret=null (a,b)'],
  ['#define VERSION 3', 'macro VERSION ret=null ()'],
  ['class Engine : public Base {', 'type Engine ret=null ()'],
  ['template <typename T>\nstruct Box {', 'type Box ret=null () <T>'],
  ['enum class Color : uint8_t {', 'type Color ret=null ()'],
  ['typedef struct node {', 'type node ret=null ()'],
  ['static const int kLimit = 10;', 'variable kLimit ret=null ()'],
  ['std::unique_ptr<Engine> Engine::create(const Config& cfg) const {', 'function create ret=std::unique_ptr<Engine> (cfg)'],
  ['operator bool() const;', 'function operator bool ret=null ()'],
  ['void set_name(const std::string& name = "a, b");', 'function set_name ret=void (name)'],
  ['SPVC_PUBLIC_API spvc_result spvc_compile(spvc_compiler c, const char** out);', 'function spvc_compile ret=spvc_result (c,out)'],
  ['MYLIB_API int __stdcall mylib_open(const char* path);', 'function mylib_open ret=int (path)'],
  ['BOOL WINAPI DllMain(HINSTANCE h, DWORD reason, LPVOID reserved);', 'function DllMain ret=BOOL (h,reason,reserved)'],
];

for (const [src, want] of cases) {
  test(src.split('\n').join(' | ').slice(0, 70), () => assert.equal(sig(P(src)), want));
}

test('skips blank and comment lines above the declaration', () => {
  const d = P('\n// helper\n\n/* note */\nint f(int x);', 0);
  assert.equal(d.name, 'f');
  assert.equal(d.startLine, 3);
});

test('param types are kept for @param type mode', () => {
  const d = P('void f(const std::map<int, T>& items, int* out);');
  assert.deepEqual(d.params, [{ name: 'items', type: 'const std::map<int, T>&' }, { name: 'out', type: 'int*' }]);
});
